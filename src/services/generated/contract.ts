// Compile-time contract between the UI's hand-written domain types
// (src/types/api.ts) and the types generated from the server's OpenAPI
// document (./api.ts). `npm run typecheck` fails when they drift:
//
//   - SameKeys: both sides name exactly the same fields.
//   - Assignable: every UI value is a valid server value. The UI types are
//     narrower (string unions where the server says string), so the check
//     runs in that direction.
//
// Telemetry types are not listed: their server endpoints are still 501 and
// the document does not describe their bodies yet.
import type * as G from './api'
import type * as UI from '@/types/api'

type Assert<T extends true> = T
type SameKeys<A, B> = [Exclude<keyof A, keyof B>, Exclude<keyof B, keyof A>] extends [never, never] ? true : { onlyUI: Exclude<keyof A, keyof B>; onlyServer: Exclude<keyof B, keyof A> }
type Assignable<A, B> = [A] extends [B] ? true : false
type Matches<A, B> = SameKeys<A, B> extends true ? Assignable<A, B> : SameKeys<A, B>

export type Contract = [
  Assert<Matches<UI.User, G.User>>,
  Assert<Matches<UI.Session, G.Session>>,
  Assert<Matches<UI.SystemStatus, G.SystemStatus>>,
  Assert<Matches<UI.Organization, G.Organization>>,
  Assert<Matches<UI.OrganizationSettings, G.OrgSettings>>,
  Assert<Matches<UI.Member, G.Member>>,
  Assert<Matches<UI.Invitation, G.Invitation>>,
  Assert<Matches<UI.CreatedInvitation, G.CreatedInvitation>>,
  Assert<Matches<UI.InvitationInfo, G.InvitationInfo>>,
  Assert<Matches<UI.SessionInfo, G.SessionInfo>>,
  Assert<Matches<UI.AuditEntry, G.AuditEntry>>,
  Assert<Matches<UI.Project, G.Project>>,
  Assert<Matches<UI.Integration, G.Integration>>,
  Assert<Matches<UI.Service, G.Service>>,
  Assert<Matches<UI.Environment, G.Environment>>,
  Assert<Matches<UI.ApiKey, G.APIKey>>,
  Assert<Matches<UI.CreatedApiKey, G.CreatedAPIKey>>,
  Assert<Matches<UI.AlertRule, G.AlertRule>>,
  Assert<Matches<UI.NotificationDestination, G.Destination>>,
  Assert<Matches<UI.IssueState, G.IssueState>>,
  Assert<Matches<UI.ApiErrorBody, G.ErrorBody>>,
]
