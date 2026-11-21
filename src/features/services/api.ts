import { useQuery } from '@tanstack/react-query'
import { api } from '@/services/api/client'
import type { ApiKey, ApiKeyKind, CreatedApiKey, Environment, Language, Service } from '@/types/api'

export interface NewService {
  name: string
  description?: string
  language: Language
  framework?: string
  environments: string[]
}

export const serviceApi = {
  list: (projectId: string) => api.get<Service[]>(`/api/v1/projects/${projectId}/services`),
  get: (id: string) => api.get<Service>(`/api/v1/services/${id}`),
  create: (projectId: string, body: NewService) => api.post<Service>(`/api/v1/projects/${projectId}/services`, body),
  update: (id: string, body: { description?: string; language?: Language; framework?: string }) => api.patch<Service>(`/api/v1/services/${id}`, body),
  remove: (id: string) => api.delete(`/api/v1/services/${id}`),
  addEnvironment: (id: string, name: string) => api.post<Environment>(`/api/v1/services/${id}/environments`, { name }),
  removeEnvironment: (envId: string) => api.delete(`/api/v1/environments/${envId}`),
  keys: (id: string) => api.get<ApiKey[]>(`/api/v1/services/${id}/api-keys`),
  projectKeys: (projectId: string) => api.get<ApiKey[]>(`/api/v1/projects/${projectId}/api-keys`),
  createKey: (id: string, body: { environment_id: string; name?: string; kind: ApiKeyKind; allowed_origins?: string[] }) => api.post<CreatedApiKey>(`/api/v1/services/${id}/api-keys`, body),
  revokeKey: (keyId: string) => api.post<ApiKey>(`/api/v1/api-keys/${keyId}/revoke`),
  rotateKey: (keyId: string) => api.post<CreatedApiKey>(`/api/v1/api-keys/${keyId}/rotate`),
  testEvent: (id: string, environment?: string) => api.post<{ accepted: number }>(`/api/v1/services/${id}/test-event`, { environment }),
  sampleTraffic: (id: string, enabled: boolean) => api.post<Service>(`/api/v1/services/${id}/sample-traffic`, { enabled }),
}

export const serviceKeys = {
  list: (projectId: string) => ['services', projectId] as const,
  one: (id: string) => ['service', id] as const,
  keys: (id: string) => ['service', id, 'keys'] as const,
  projectKeys: (projectId: string) => ['project-keys', projectId] as const,
}

export const useServices = (projectId: string | undefined) =>
  useQuery({ queryKey: serviceKeys.list(projectId ?? ''), queryFn: () => serviceApi.list(projectId!), enabled: !!projectId })
