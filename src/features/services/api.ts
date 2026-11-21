import { useQuery } from '@tanstack/react-query'
import { api } from '@/services/api/client'
import type { ApiKey, ApiKeyKind, CreatedApiKey, Environment, ItemList, Language, Service } from '@/types/api'

export interface NewService {
  name: string
  description?: string
  language: Language
  framework?: string
  environments: string[]
}

/** Where a service lives. */
export interface ServiceRef {
  org: string
  project: string
  service: string
}

/** The reference of a service the API returned. */
export const refOf = (s: Service): ServiceRef => ({ org: s.organization_id, project: s.project_id, service: s.id })

const proj = (org: string, project: string) => `/api/v1/orgs/${org}/projects/${project}`
const svc = (r: ServiceRef) => `${proj(r.org, r.project)}/services/${r.service}`

export const serviceApi = {
  list: async (org: string, project: string) => (await api.get<ItemList<Service>>(`${proj(org, project)}/services`)).items,
  get: (r: ServiceRef) => api.get<Service>(svc(r)),
  create: (org: string, project: string, body: NewService) => api.post<Service>(`${proj(org, project)}/services`, body),
  update: (r: ServiceRef, body: { description?: string; language?: Language; framework?: string }) => api.patch<Service>(svc(r), body),
  remove: (r: ServiceRef) => api.delete(svc(r)),
  addEnvironment: (r: ServiceRef, name: string) => api.post<Environment>(`${svc(r)}/environments`, { name }),
  removeEnvironment: (r: ServiceRef, envId: string) => api.delete(`${svc(r)}/environments/${envId}`),
  keys: async (r: ServiceRef) => (await api.get<ItemList<ApiKey>>(`${proj(r.org, r.project)}/api-keys`, { service: r.service })).items,
  projectKeys: async (org: string, project: string) => (await api.get<ItemList<ApiKey>>(`${proj(org, project)}/api-keys`)).items,
  createKey: (r: ServiceRef, body: { environment_id: string; name?: string; kind: ApiKeyKind; allowed_origins?: string[] }) => api.post<CreatedApiKey>(`${svc(r)}/api-keys`, body),
  revokeKey: (org: string, project: string, keyId: string) => api.post<ApiKey>(`${proj(org, project)}/api-keys/${keyId}/revoke`),
  /** A legacy key needs the service and environment it should move to. */
  rotateKey: (org: string, project: string, keyId: string, target?: { service_id: string; environment_id: string }) =>
    api.post<CreatedApiKey>(`${proj(org, project)}/api-keys/${keyId}/rotate`, target ?? {}),
  // Demo backend only: stand-ins for SDK traffic.
  testEvent: (r: ServiceRef, environment?: string) => api.post<{ accepted: number }>(`${svc(r)}/test-event`, { environment }),
  sampleTraffic: (r: ServiceRef, enabled: boolean) => api.post<Service>(`${svc(r)}/sample-traffic`, { enabled }),
}

export const serviceKeys = {
  list: (projectId: string) => ['services', projectId] as const,
  one: (id: string) => ['service', id] as const,
  keys: (id: string) => ['service', id, 'keys'] as const,
  projectKeys: (projectId: string) => ['project-keys', projectId] as const,
}

export const useServices = (orgId: string | undefined, projectId: string | undefined) =>
  useQuery({ queryKey: serviceKeys.list(projectId ?? ''), queryFn: () => serviceApi.list(orgId!, projectId!), enabled: !!orgId && !!projectId })
