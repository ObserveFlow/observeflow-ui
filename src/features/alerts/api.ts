import { api } from '@/services/api/client'
import type { AlertEvent, AlertRule, NotificationDestination } from '@/types/api'

export type RuleInput = Omit<AlertRule, 'id' | 'project_id' | 'created_at' | 'state'>

export const alertApi = {
  rules: (project_id: string) => api.get<AlertRule[]>('/api/v1/alerts/rules', { project_id }),
  createRule: (project_id: string, body: RuleInput) => api.post<AlertRule>('/api/v1/alerts/rules', { project_id, ...body }),
  updateRule: (id: string, body: Partial<RuleInput>) => api.patch<AlertRule>(`/api/v1/alerts/rules/${id}`, body),
  deleteRule: (id: string) => api.delete(`/api/v1/alerts/rules/${id}`),
  history: (project_id: string, from: number, to: number) => api.get<AlertEvent[]>('/api/v1/alerts/history', { project_id, from, to }),
  destinations: (organization_id: string) => api.get<NotificationDestination[]>('/api/v1/alerts/destinations', { organization_id }),
  createDestination: (body: Omit<NotificationDestination, 'id' | 'created_at'>) => api.post<NotificationDestination>('/api/v1/alerts/destinations', body),
  deleteDestination: (id: string) => api.delete(`/api/v1/alerts/destinations/${id}`),
  testDestination: (id: string) => api.post<{ delivered: boolean }>(`/api/v1/alerts/destinations/${id}/test`),
}
