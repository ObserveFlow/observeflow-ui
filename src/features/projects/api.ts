import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/services/api/client'
import type { Project } from '@/types/api'

export const projectApi = {
  list: (organization_id: string) => api.get<Project[]>('/api/v1/projects', { organization_id }),
  get: (id: string) => api.get<Project>(`/api/v1/projects/${id}`),
  create: (body: { organization_id: string; name: string; description?: string }) => api.post<Project>('/api/v1/projects', body),
  update: (id: string, body: { name?: string; description?: string }) => api.patch<Project>(`/api/v1/projects/${id}`, body),
  remove: (id: string) => api.delete(`/api/v1/projects/${id}`),
}

export const projectKeys = {
  list: (orgId: string) => ['projects', orgId] as const,
}

export const useProjects = (orgId: string | undefined) =>
  useQuery({ queryKey: projectKeys.list(orgId ?? ''), queryFn: () => projectApi.list(orgId!), enabled: !!orgId })

export function useCreateProject(orgId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { name: string; description?: string }) => projectApi.create({ organization_id: orgId, ...body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: projectKeys.list(orgId) }),
  })
}
