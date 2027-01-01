// Domain types shared by the API client, the mock backend and the UI.
// They describe the JSON that observeflow-server's REST API is expected to
// return; see docs/api-contract.md. Timestamps are ISO-8601 strings.

export type ID = string

// ---------- Errors ----------

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> }
}

// ---------- System / auth ----------

export interface SystemStatus {
  initialized: boolean
  public_signup: boolean
  email_delivery: boolean
  version: string
  mode: 'mock' | 'http'
  signup_mode?: 'single' | 'multiple'
  owner_signup_allowed?: boolean
  multi_owner?: boolean
}

export interface User {
  id: ID
  email: string
  name: string
  email_verified: boolean
  created_at: string
}

export interface Session {
  user: User
  memberships: Array<{ organization: Organization; role: Role }>
}

/** Mock mode only: links that would have been emailed. */
export interface DevMail {
  id: ID
  to: string
  subject: string
  link: string
  sent_at: string
}

// ---------- Organizations ----------

export type Role = 'owner' | 'admin' | 'member' | 'viewer'

export interface OrganizationSettings {
  require_email_verification: boolean
  allowed_email_domains: string[]
  default_member_role: Role
}

export interface Organization {
  id: ID
  name: string
  slug: string
  created_at: string
  settings: OrganizationSettings
}

export interface Member {
  id: ID
  organization_id: ID
  role: Role
  joined_at: string
  user: Pick<User, 'id' | 'email' | 'name'>
}

export interface Invitation {
  id: ID
  organization_id: ID
  email: string
  role: Role
  status: 'pending' | 'accepted' | 'revoked' | 'expired'
  invited_by: string
  created_at: string
  expires_at: string
}

/** A created invitation. link is set when the email was not delivered. */
export type CreatedInvitation = Invitation & { link: string | null }

export interface InvitationInfo {
  email: string
  role: Role
  organization: { id: ID; name: string }
  invited_by: string
  expires_at: string
}

/** One of the signed-in user's sessions (a browser or device). */
export interface SessionInfo {
  id: string
  created_at: string
  last_seen_at: string
  ip: string
  user_agent: string
  current: boolean
}

export interface AuditEntry {
  id: ID
  organization_id: ID
  actor: string
  action: string
  target: string
  created_at: string
  ip: string
}

// ---------- Projects / services ----------

export interface Project {
  id: ID
  organization_id: ID
  name: string
  slug: string
  description: string
  created_at: string
  service_count: number
}

export type Language = 'go' | 'javascript' | 'react' | 'node' | 'python' | 'php' | 'java' | 'other'

export interface Integration {
  language: Language
  framework: string
  sdk_name: string
  sdk_version: string
}

export interface Service {
  id: ID
  organization_id: ID
  project_id: ID
  name: string
  slug: string
  description: string
  integration: Integration
  environments: Environment[]
  created_at: string
  /** Last time any telemetry arrived; null means never. */
  last_seen_at: string | null
}

export interface Environment {
  id: ID
  service_id: ID
  name: string
  created_at: string
}

export type ApiKeyKind = 'secret' | 'public'

export interface ApiKey {
  id: ID
  organization_id: ID
  project_id: ID
  service_id: ID
  environment_id: ID
  environment: string
  service: string
  name: string
  kind: ApiKeyKind
  /** First characters of the key, safe to display. */
  prefix: string
  allowed_origins: string[]
  created_by: string
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
  /** Imported from a v1 config file; rotate it into a service's key. */
  legacy: boolean
}

export interface CreatedApiKey {
  api_key: ApiKey
  /** The full secret. Returned once and never again. */
  secret: string
}

// ---------- Telemetry ----------

export type LogSeverity = 'debug' | 'info' | 'warn' | 'error' | 'fatal'

export interface LogEntry {
  id: ID
  timestamp: string
  severity: LogSeverity
  message: string
  service_id: ID
  service: string
  environment: string
  trace_id: string | null
  span_id: string | null
  attributes: Record<string, string | number | boolean>
}

export interface StackFrame {
  function: string
  file: string
  line: number
  in_project: boolean
}

export type IssueStatus = 'unresolved' | 'resolved' | 'ignored'

export interface Issue {
  id: ID
  project_id: ID
  error_type: string
  message: string
  culprit: string
  status: IssueStatus
  assignee: Pick<User, 'id' | 'name' | 'email'> | null
  unhandled: boolean
  first_seen: string
  last_seen: string
  /** Occurrences inside the requested time range. */
  count: number
  /** Occurrences since first seen. */
  total_count: number
  services: Array<{ id: ID; name: string }>
  environments: string[]
  /** Occurrences per bucket across the requested time range. */
  trend: number[]
}

export interface ErrorEvent {
  id: ID
  issue_id: ID
  timestamp: string
  service_id: ID
  service: string
  environment: string
  error_type: string
  message: string
  unhandled: boolean
  stack: StackFrame[]
  causes: Array<{ error_type: string; message: string; stack: StackFrame[] }>
  attributes: Record<string, string | number | boolean>
  trace_id: string | null
  span_id: string | null
  app_version: string
  hostname: string
  sdk_name: string
  sdk_version: string
}

export type SpanStatus = 'ok' | 'error'

export interface Span {
  trace_id: string
  span_id: string
  parent_span_id: string | null
  service_id: ID
  service: string
  environment: string
  name: string
  kind: 'server' | 'client' | 'internal' | 'producer' | 'consumer'
  /** Epoch milliseconds. */
  start: number
  duration_ms: number
  status: SpanStatus
  status_message: string
  attributes: Record<string, string | number | boolean>
}

export interface TraceSummary {
  trace_id: string
  root_service: string
  root_name: string
  start: string
  duration_ms: number
  span_count: number
  error_count: number
  services: string[]
  environment: string
}

export interface Trace {
  trace_id: string
  spans: Span[]
  errors: Array<{ issue_id: ID; event_id: ID; span_id: string | null; error_type: string; message: string }>
}

export type Point = [number, number]

export interface Series {
  name: string
  points: Point[]
}

export interface MetricsResponse {
  bucket_ms: number
  request_rate: Series[]
  error_rate: Series[]
  latency: Series[]
  cpu: Series[]
  memory: Series[]
  custom: Array<{ name: string; unit: string; series: Series[] }>
}

export interface ServiceHealth {
  service_id: ID
  service: string
  language: Language
  status: 'healthy' | 'degraded' | 'critical' | 'no_data'
  request_count: number
  error_rate: number
  p95_ms: number
  last_seen_at: string | null
}

export interface OverviewResponse {
  totals: {
    errors: number
    error_rate: number
    logs: number
    requests: number
    avg_response_ms: number
    traces: number
  }
  previous: OverviewResponse['totals']
  bucket_ms: number
  requests_series: Series[]
  errors_series: Series[]
  service_health: ServiceHealth[]
  recent_critical_errors: Issue[]
  recent_alerts: AlertEvent[]
}

export interface UsageResponse {
  days: Array<{ date: string; logs: number; errors: number; spans: number; metrics: number }>
  totals: { logs: number; errors: number; spans: number; metrics: number }
}

// ---------- Alerts ----------

export type AlertRuleType = 'error_rate' | 'latency' | 'critical_error' | 'availability'

export interface AlertRule {
  id: ID
  project_id: ID
  name: string
  type: AlertRuleType
  service_id: ID | null
  environment: string | null
  /** Percent for error_rate, ms for latency, minutes without data for availability. */
  threshold: number
  window_minutes: number
  severity: 'warning' | 'critical'
  destination_ids: ID[]
  enabled: boolean
  state: 'ok' | 'firing'
  created_at: string
}

export type DestinationType = 'email' | 'slack' | 'webhook' | 'pagerduty'

export interface NotificationDestination {
  id: ID
  organization_id: ID
  type: DestinationType
  name: string
  target: string
  created_at: string
}

export interface AlertEvent {
  id: ID
  rule_id: ID
  rule_name: string
  severity: 'warning' | 'critical'
  state: 'firing' | 'resolved'
  value: string
  triggered_at: string
  resolved_at: string | null
}

export interface IssueState {
  fingerprint: string
  status: IssueStatus
  assignee_id: ID | null
  updated_by: ID
  updated_at: string | null
}

/** How every list endpoint wraps its results. */
export interface ItemList<T> {
  items: T[]
}

// ---------- Pagination ----------

export interface Page<T> {
  items: T[]
  total: number
  next_cursor: string | null
}
