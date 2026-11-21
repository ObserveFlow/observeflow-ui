import { api, type Query } from '@/services/api/client'
import type { ErrorEvent, Issue, IssueStatus, LogEntry, MetricsResponse, OverviewResponse, Page, Series, Trace, TraceSummary } from '@/types/api'

// Telemetry query APIs (blueprint §7). Every call is scoped to a project; the
// server enforces that the signed-in user may read it.

export interface Scope {
  project_id: string
  from: number
  to: number
}

export const telemetryApi = {
  overview: (q: Scope & Query) => api.get<OverviewResponse>('/api/v1/dashboard/overview', q),
  logs: (q: Scope & Query) => api.get<Page<LogEntry>>('/api/v1/logs', q),
  logHistogram: (q: Scope & Query) => api.get<{ bucket_ms: number; series: Series[] }>('/api/v1/logs/histogram', q),
  issues: (q: Scope & Query) => api.get<Page<Issue>>('/api/v1/errors', q),
  issue: (id: string, q: Scope) => api.get<Issue>(`/api/v1/errors/${id}`, { ...q }),
  updateIssue: (id: string, project_id: string, body: { status?: IssueStatus; assignee_id?: string | null }) => api.patch<Issue>(`/api/v1/errors/${id}?project_id=${project_id}`, body),
  issueEvents: (id: string, q: { project_id: string; cursor?: string; limit?: number; environment?: string[] }) => api.get<Page<ErrorEvent>>(`/api/v1/errors/${id}/events`, q),
  event: (id: string, project_id: string) => api.get<ErrorEvent>(`/api/v1/events/${id}`, { project_id }),
  traces: (q: Scope & Query) => api.get<Page<TraceSummary>>('/api/v1/traces', q),
  trace: (id: string, project_id: string) => api.get<Trace>(`/api/v1/traces/${id}`, { project_id }),
  metrics: (q: Scope & Query) => api.get<MetricsResponse>('/api/v1/metrics', q),
}
