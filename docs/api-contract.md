# API contract between observeflow-ui and observeflow-server

The management API is now served by `observeflow-server`. Its source of truth is
the OpenAPI 3.1 document that the server generates from its Go view types:

- [`observeflow-server/docs/openapi.json`](../../observeflow-server/docs/openapi.json),
  also served at `GET /api/v1/openapi.json`. Every operation carries
  `x-min-role`.
- The design behind it: [`observeflow-server/docs/management_api.md`](../../observeflow-server/docs/management_api.md).

This page covers how the UI stays in step with that document, and the
telemetry query parameters, which the document does not describe.

## Keeping the UI in step

| Piece | What it does |
|---|---|
| `npm run gen:api` | Regenerates [`src/services/generated/api.ts`](../src/services/generated/api.ts) from `openapi.json`: one interface per schema, plus the list of `operations`. |
| `npm run check:api` | Fails when the generated file is stale. Run it in CI. |
| [`src/services/generated/contract.ts`](../src/services/generated/contract.ts) | Compile-time check, run by `npm run typecheck`. For each hand-written type in `src/types/api.ts`, both sides must name the same fields, and every UI value must be a valid server value. |
| [`src/services/generated/routes.test.ts`](../src/services/generated/routes.test.ts) | Every route in the mock backend must be a real server operation (demo-only routes excepted). |

When the server's views change, run `npm run gen:api` and then `npm run typecheck`. The errors point at the UI types that drifted.

The UI keeps hand-written types on purpose. They are narrower than the generated ones: `Role` is a union of strings, while the server's schema just says `string`.

## Conventions

| Topic | Rule |
|---|---|
| Base path | `/api/v1`. Paths nest under the tenant: `/orgs/{org}/projects/{project}/services/{service}/…`. The server returns 404 when the nesting is wrong, such as a real project under another organization. |
| Auth | HTTP-only session cookie (`__Host-of_session` over TLS, `of_session` otherwise), set by setup, signup and login. The UI sends `credentials: 'include'` and never sees a token. Sessions slide on activity, so there is no refresh endpoint. |
| CSRF | `SameSite=Lax`, plus an `Origin` check on every mutating request, plus `Content-Type: application/json` for request bodies. |
| Lists | Every list comes wrapped as `{ "items": [...] }` (`ItemList<T>`). Telemetry pages are `Page<T> = { items, total, next_cursor }`. |
| Time | `from` and `to` are epoch milliseconds, with `from` inclusive and `to` exclusive. Response timestamps are ISO-8601, except `Span.start`, which is epoch milliseconds. |
| Errors | `{ "error": { "code", "message", "fields"? } }`. `fields` maps form fields to messages. |
| 401 / 403 / 404 | 401 means signed out. 403 means the role is too low or the email is unverified (`email_unverified`). 404 means missing **or not visible**: outsiders never learn that a resource exists. |
| Destructive deletes | Deleting an organization or a project needs `{ "confirm": "<its slug>" }`. Otherwise the server answers 422. |
| Invitations | `POST …/invitations` returns `CreatedInvitation`. When the server cannot send email, `link` holds the accept URL for the admin to share. Otherwise `link` is `null`. |
| Legacy keys | Keys imported from a v1 config have `legacy: true`. To rotate one, send `{ service_id, environment_id }` naming its new home. |

## Roles

`viewer` < `member` < `admin` < `owner`. The minimum role for each operation is the `x-min-role` in `openapi.json`. In summary:

| Action | Minimum role |
|---|---|
| Read anything in the organization, including API key metadata (never secrets or hashes) | viewer |
| Change issue status or assignee, manage alert rules | member |
| Projects, services, environments, API keys, invitations, member roles, destinations, organization settings | admin |
| Delete the organization; grant or remove `owner` | owner |
| Installation settings (`PATCH /system/settings`) | owner of any organization |

## Telemetry queries

These routes sit under `/orgs/{org}/projects/{project}` and take `from` and
`to` (default: the last 24 hours). `service_id`, `environment`, `severity` and
`status` can be comma-separated or repeated. Response bodies are in
`openapi.json` and are checked by `contract.ts`.

On the server:

- Every event is a log line. Errors are the events with an error type or error
  severity. They are grouped into issues by a fingerprint, and an issue's `id`
  is that fingerprint.
- Severities map as `info`, `warn` and `error`. The SDK does not send `debug`
  or `fatal`, so filtering by those finds nothing.
- Traces and metrics arrive over OTLP. Requests are server and consumer spans
  plus root spans. They drive the metrics page's request rate, error rate and
  latency, and the overview's `requests`, `error_rate`, `avg_response_ms` and
  `requests_series`. `traces` counts root spans.
- A service's health follows the mock's rule when it has requests (`critical`
  above 5% errors, `degraded` above 2% or with a p95 over 1500 ms). Without
  requests it is `degraded` once errors were reported, `healthy` with other
  events, and `no_data` otherwise.
- Metrics: `cpu` is a percentage of one core, `memory` is MB, and custom metrics
  are counters per interval, gauge averages, or histogram means
  (`unit` ends in "(mean)").
- `trace_id` and `span_id` are set on logs and events reported inside a span
  (the Go SDK reads them from a `context.Context`). `Trace.errors` lists the
  error events of a trace.
- Alert history lists the incidents the server's alert evaluator recorded:
  the times a rule fired, and notified its destinations. A rule's `state` is
  `firing` while it has an open incident. With the evaluator off
  (`alerts.evaluate: false`), history is computed from telemetry when
  requested instead.

| Method | Path | Extra query | Returns |
|---|---|---|---|
| GET | `/overview` | `environment` | `OverviewResponse`. `previous` covers the window just before. |
| GET | `/logs` | `severity, service_id, environment, q, trace_id, span_id, cursor, limit` | `Page<LogEntry>`, newest first |
| GET | `/logs/histogram` | `severity, service_id, environment` | `{ bucket_ms, series }`, with one series per severity |
| GET | `/errors` | `status, service_id, environment, q, sort (last_seen\|first_seen\|count), cursor, limit` | `Page<Issue>`. `count` and `trend` (24 buckets) cover the range. |
| GET | `/errors/{issue}` | | `Issue` |
| GET | `/errors/{issue}/events` | `environment, cursor, limit` | `Page<ErrorEvent>`, newest first |
| GET | `/events/{event}` | | `ErrorEvent` |
| GET | `/traces` | `service_id, environment, status, min_duration, q, cursor, limit` | `Page<TraceSummary>` |
| GET | `/traces/{trace}` | | `Trace` |
| GET | `/metrics` | `service_id, environment` | `MetricsResponse` |
| GET | `/alerts/history` | | `AlertEvent[]`, newest first |

Issue state is already stored. `PUT /issues/{fingerprint}` with `{ status, assignee_id }` returns `IssueState`, and the assignee must be a member.

The UI relies on correlation through `ErrorEvent.trace_id`/`span_id`, `LogEntry.trace_id`/`span_id` and `Trace.errors[]`.

## Mock-only endpoints

The server does not have these routes. (`POST …/services/{service}/test-event`
was mock-only. The server now stores a real test log line and error.)

| Path | Purpose |
|---|---|
| `POST …/services/{service}/sample-traffic` | Turns synthetic traffic on for a service. |
| `GET /dev/mail` | Emails that would have been sent, shown on the sign-in pages. |
| `POST /dev/reset` | Resets to the demo data or to an empty install. |
