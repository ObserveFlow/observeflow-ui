import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/services/api/client'
import type { ItemList, Project } from '@/types/api'

const p = (org: string, project?: string) => `/api/v1/orgs/${org}/projects${project ? `/${project}` : ''}`

export const projectApi = {
  list: async (org: string) => (await api.get<ItemList<Project>>(p(org))).items,
  get: (org: string, id: string) => api.get<Project>(p(org, id)),
  create: (org: string, body: { name: string; description?: string }) => api.post<Project>(p(org), body),
  update: (org: string, id: string, body: { name?: string; description?: string }) => api.patch<Project>(p(org, id), body),
  /** confirm must be the project's slug. */
  remove: (org: string, id: string, confirm: string) => api.request<void>('DELETE', p(org, id), { confirm }),
}

export const projectKeys = {
  list: (orgId: string) => ['projects', orgId] as const,
}

export const useProjects = (orgId: string | undefined) =>
  useQuery({ queryKey: projectKeys.list(orgId ?? ''), queryFn: () => projectApi.list(orgId!), enabled: !!orgId })

export function useCreateProject(orgId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { name: string; description?: string }) => projectApi.create(orgId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: projectKeys.list(orgId) }),
  })
}
