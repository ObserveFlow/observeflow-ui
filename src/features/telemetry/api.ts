import { api, type Query } from '@/services/api/client'
import type { ErrorEvent, Issue, IssueState, IssueStatus, LogEntry, MetricsResponse, OverviewResponse, Page, Series, Trace, TraceSummary } from '@/types/api'

// Telemetry query APIs, nested under the project they read.

export interface Scope {
  org_id: string
  project_id: string
  from: number
  to: number
}

type Ref = { org_id: string; project_id: string }

const base = (r: Ref) => `/api/v1/orgs/${r.org_id}/projects/${r.project_id}`
/** The query without the IDs that are already in the path. */
const q = <T extends Ref>(s: T): Query => {
  const { org_id: _o, project_id: _p, ...rest } = s
  void _o
  void _p
  return rest as unknown as Query
}

export const telemetryApi = {
  overview: (s: Scope & Query) => api.get<OverviewResponse>(`${base(s)}/overview`, q(s)),
  logs: (s: Scope & Query) => api.get<Page<LogEntry>>(`${base(s)}/logs`, q(s)),
  logHistogram: (s: Scope & Query) => api.get<{ bucket_ms: number; series: Series[] }>(`${base(s)}/logs/histogram`, q(s)),
  issues: (s: Scope & Query) => api.get<Page<Issue>>(`${base(s)}/errors`, q(s)),
  issue: (id: string, s: Scope) => api.get<Issue>(`${base(s)}/errors/${id}`, q(s)),
  setIssueState: (r: Ref, fingerprint: string, body: { status: IssueStatus; assignee_id: string | null }) =>
    api.put<IssueState>(`${base(r)}/issues/${encodeURIComponent(fingerprint)}`, body),
  issueEvents: (id: string, s: Ref & { cursor?: string; limit?: number; environment?: string[] }) => api.get<Page<ErrorEvent>>(`${base(s)}/errors/${id}/events`, q(s)),
  event: (id: string, r: Ref) => api.get<ErrorEvent>(`${base(r)}/events/${id}`),
  traces: (s: Scope & Query) => api.get<Page<TraceSummary>>(`${base(s)}/traces`, q(s)),
  trace: (id: string, r: Ref) => api.get<Trace>(`${base(r)}/traces/${id}`),
  metrics: (s: Scope & Query) => api.get<MetricsResponse>(`${base(s)}/metrics`, q(s)),
}
