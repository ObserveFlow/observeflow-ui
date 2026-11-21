# API contract expected by observeflow-ui

This is every REST endpoint the dashboard calls. None of them exist in
`observeflow-server` yet (see `observeflow-server/docs/gap_report.md`). The
in-browser mock backend (`src/services/mock/`) implements all of them and is the
reference behaviour; `src/services/mock/server.test.ts` pins the important rules.

Response and request shapes are the TypeScript types in
[`src/types/api.ts`](../src/types/api.ts).

## Conventions

| Topic | Rule |
|---|---|
| Base path | `/api/v1`. The UI reaches it through `VITE_API_BASE_URL` or the Vite dev proxy. |
| Auth | Secure, HTTP-only session cookie set by login, setup and signup. The UI sends `credentials: 'include'` and never sees a token. Ingestion API keys must be rejected on every endpoint here. |
| Time | `from` and `to` are epoch **milliseconds**; `from` is inclusive, `to` exclusive. Timestamps in responses are ISO-8601 strings, except `Span.start`, which is epoch milliseconds. |
| Lists in queries | Comma-separated: `?severity=error,fatal&service_id=a,b`. |
| Pagination | `Page<T> = { items, total, next_cursor }`. `next_cursor` is opaque; pass it back as `?cursor=`. `total` is `-1` when counting would be expensive (for example a text search). Logs and traces are newest first. |
| Errors | Non-2xx bodies are `{ "error": { "code", "message", "fields"? } }`. `fields` maps form fields to messages, which the UI shows under the inputs. |
| 401 | No or expired session. The UI drops its session and shows sign-in. |
| 403 | Signed in, but the role is too low, or the email is unverified (`code: email_unverified`). |
| 404 | Missing **or not visible to this user**. Never reveal that another tenant's resource exists. |
| Tenancy | Every project-scoped query takes `project_id`. The server checks membership of the project's organization and filters storage by it. Trace, issue and event ids from another project must return 404. |

## Roles

`viewer` < `member` < `admin` < `owner`.

| Action | Minimum role |
|---|---|
| Read anything in the organization | viewer |
| Change issue status/assignee, manage alert rules, send test events | member |
| Projects, services, environments, API keys, invitations, member roles, destinations, org settings | admin |
| Delete the organization, grant or remove `owner`, installation settings | owner |

## System and authentication

| Method | Path | Body / query | Returns | Notes |
|---|---|---|---|---|
| GET | `/system/status` | | `SystemStatus` | Public. `initialized: false` sends the UI to first-admin setup. |
| PATCH | `/system/settings` | `{ public_signup }` | `{ public_signup }` | Owner of any organization. Instance-wide. |
| POST | `/setup` | `{ name, email, password, organization_name }` | `Session` | Only while not initialized, then `409 already_initialized`. Also exposed as a CLI bootstrap. |
| POST | `/auth/signup` | `{ name, email, password, invitation_token? }` | `Session` | `403 signup_disabled` unless public sign-up is on or a valid invitation is given. Sends a verification email unless the invitation email matches. |
| POST | `/auth/login` | `{ email, password }` | `Session` | Same `401 invalid_credentials` message for unknown email and wrong password. Rate limited. |
| POST | `/auth/logout` | | 204 | |
| GET | `/auth/me` | | `Session` | 401 when signed out. |
| POST | `/auth/refresh` | | `Session` | |
| PATCH | `/auth/me` | `{ name }` | `Session` | |
| POST | `/auth/change-password` | `{ current_password, new_password }` | 204 | Signs out the user's other sessions. |
| POST | `/auth/verify-email` | `{ token }` | `{ verified }` | `400 invalid_token` when unknown or expired. |
| POST | `/auth/resend-verification` | | 204 | |
| POST | `/auth/forgot-password` | `{ email }` | 204 | Always 204, whether or not the email exists. |
| POST | `/auth/reset-password` | `{ token, password }` | 204 | One-time token, 1 hour. Signs out every session. |

Passwords: at least 10 characters; hash with Argon2id.

## Organizations, members, invitations

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/organizations` | | `Array<Organization & { role }>` |
| POST | `/organizations` | `{ name }` | `Organization` (caller becomes owner; requires a verified email) |
| GET / PATCH / DELETE | `/organizations/:id` | PATCH: `{ name?, settings? }` | `Organization` |
| GET | `/members?organization_id=` | | `Member[]` |
| PATCH | `/members/:id` | `{ role }` | `Member` (`409 last_owner` protects the last owner) |
| DELETE | `/members/:id` | | 204 (members may remove themselves) |
| GET | `/invitations?organization_id=` | | `Invitation[]` (pending and expired) |
| POST | `/invitations` | `{ organization_id, email, role }` | `Invitation` (emails an `/accept-invite?token=` link; respects `allowed_email_domains`) |
| DELETE | `/invitations/:id` | | 204 |
| GET | `/invitations/lookup?token=` | | `{ email, role, organization, invited_by }` (public) |
| POST | `/invitations/accept` | `{ token }` | `Session` (`403 wrong_account` if the signed-in email differs) |
| GET | `/audit-logs?organization_id=&limit=` | | `AuditEntry[]` (admin) |
| GET | `/dashboard/usage?organization_id=&days=` | | `UsageResponse` |

## Projects, services, environments, API keys

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/projects?organization_id=` | | `Project[]` |
| POST | `/projects` | `{ organization_id, name, description? }` | `Project` |
| GET / PATCH / DELETE | `/projects/:id` | PATCH: `{ name?, description? }` | `Project` |
| GET | `/projects/:id/services` | | `Service[]` |
| POST | `/projects/:id/services` | `{ name, description?, language, framework?, environments: string[] }` | `Service` (name is slugified and unique per project) |
| GET / PATCH / DELETE | `/services/:id` | PATCH: `{ description?, language?, framework? }` | `Service` (name is immutable: SDKs report it) |
| GET / POST | `/services/:id/environments` | POST: `{ name }` | `Environment[]` / `Environment` |
| DELETE | `/environments/:id` | | 204 (`409 in_use` while it has active keys) |
| GET | `/services/:id/api-keys` | | `ApiKey[]` |
| GET | `/projects/:id/api-keys` | | `ApiKey[]` |
| POST | `/services/:id/api-keys` | `{ environment_id, name?, kind: 'secret' \| 'public', allowed_origins? }` | `CreatedApiKey` |
| POST | `/api-keys/:id/revoke` | | `ApiKey` |
| POST | `/api-keys/:id/rotate` | | `CreatedApiKey` (new key; the old one is revoked) |

Key rules: generate from a CSPRNG; store only a hash (SHA-256 is right for
256-bit random keys); return the secret only in `CreatedApiKey`; never include
the hash in responses. A key identifies organization, project, service **and**
environment, so ingestion derives all four from it. `public` keys need at least
one allowed origin, are rate limited, and can only ingest.

`Service.last_seen_at` is the time of the last telemetry received from the
service; the UI shows "Waiting for first event", "Connected" (under 1 hour) or
"Silent since…".

## Telemetry queries

All take `project_id`, `from` and `to`.

| Method | Path | Extra query | Returns |
|---|---|---|---|
| GET | `/dashboard/overview` | `environment` | `OverviewResponse`. `previous` is the same window immediately before. |
| GET | `/logs` | `severity, service_id, environment, q, trace_id, span_id, cursor, limit` | `Page<LogEntry>` |
| GET | `/logs/histogram` | `severity, service_id, environment` | `{ bucket_ms, series: Series[] }`, one series per severity |
| GET | `/errors` | `status, service_id, environment, q, sort (last_seen\|first_seen\|count), cursor, limit` | `Page<Issue>`. `count` and `trend` cover the range; `trend` has 24 buckets. Default status filter in the UI is `unresolved`. |
| GET | `/errors/:id` | | `Issue` |
| PATCH | `/errors/:id?project_id=` | `{ status?, assignee_id? }` | `Issue`. The assignee must be an organization member. |
| GET | `/errors/:id/events` | `environment, cursor, limit` | `Page<ErrorEvent>`, newest first |
| GET | `/events/:id` | | `ErrorEvent` |
| GET | `/traces` | `service_id, environment, status (ok\|error), min_duration (ms), q (operation or trace id), cursor, limit` | `Page<TraceSummary>` |
| GET | `/traces/:id` | | `Trace`: all spans plus the error events recorded in it |
| GET | `/metrics` | `service_id, environment` | `MetricsResponse`. With exactly one `service_id`, `latency` holds p50/p95/p99; otherwise p95 per service. |

Correlation the UI relies on: `ErrorEvent.trace_id`/`span_id`,
`LogEntry.trace_id`/`span_id` and `Trace.errors[].issue_id`/`span_id`. These need
`trace_id` and `span_id` in the ingestion contract (gap report C-8).

## Alerts

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/alerts/rules?project_id=` | | `AlertRule[]` (`state` is computed) |
| POST | `/alerts/rules` | `{ project_id, ...RuleInput }` | `AlertRule` |
| PATCH / DELETE | `/alerts/rules/:id` | PATCH: partial `RuleInput` | `AlertRule` |
| GET | `/alerts/history?project_id=&from=&to=` | | `AlertEvent[]`, newest first |
| GET | `/alerts/destinations?organization_id=` | | `NotificationDestination[]` |
| POST | `/alerts/destinations` | `{ organization_id, type, name, target }` | `NotificationDestination` |
| DELETE | `/alerts/destinations/:id` | | 204 (also removed from rules) |
| POST | `/alerts/destinations/:id/test` | | `{ delivered }` |

## Mock-only endpoints

The real server does not need these.

| Path | Purpose |
|---|---|
| `POST /services/:id/test-event` | Stands in for SDK traffic during onboarding. A real server could offer the same to verify a key. |
| `POST /services/:id/sample-traffic` | Turns synthetic traffic on for a service. |
| `GET /dev/mail` | Emails that would have been sent, shown on the sign-in pages. |
| `POST /dev/reset` | Resets to the demo data or to an empty install. |
