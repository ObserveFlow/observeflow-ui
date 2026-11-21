import { api } from '@/services/api/client'
import type { AlertEvent, AlertRule, ItemList, NotificationDestination } from '@/types/api'

export type RuleInput = Omit<AlertRule, 'id' | 'project_id' | 'created_at' | 'state'>

const proj = (org: string, project: string) => `/api/v1/orgs/${org}/projects/${project}`

export const alertApi = {
  rules: async (org: string, project: string) => (await api.get<ItemList<AlertRule>>(`${proj(org, project)}/alert-rules`)).items,
  createRule: (org: string, project: string, body: RuleInput) => api.post<AlertRule>(`${proj(org, project)}/alert-rules`, body),
  updateRule: (org: string, project: string, id: string, body: Partial<RuleInput>) => api.patch<AlertRule>(`${proj(org, project)}/alert-rules/${id}`, body),
  deleteRule: (org: string, project: string, id: string) => api.delete(`${proj(org, project)}/alert-rules/${id}`),
  history: async (org: string, project: string, from: number, to: number) => (await api.get<ItemList<AlertEvent>>(`${proj(org, project)}/alerts/history`, { from, to })).items,
  destinations: async (org: string) => (await api.get<ItemList<NotificationDestination>>(`/api/v1/orgs/${org}/destinations`)).items,
  createDestination: (org: string, body: Pick<NotificationDestination, 'type' | 'name' | 'target'>) => api.post<NotificationDestination>(`/api/v1/orgs/${org}/destinations`, body),
  deleteDestination: (org: string, id: string) => api.delete(`/api/v1/orgs/${org}/destinations/${id}`),
  testDestination: (org: string, id: string) => api.post<void>(`/api/v1/orgs/${org}/destinations/${id}/test`),
}
