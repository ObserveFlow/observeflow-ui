import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/services/api/client'
import type { AuditEntry, Invitation, Member, Organization, Role, UsageResponse } from '@/types/api'

export const orgApi = {
  list: () => api.get<Array<Organization & { role: Role }>>('/api/v1/organizations'),
  create: (name: string) => api.post<Organization>('/api/v1/organizations', { name }),
  get: (id: string) => api.get<Organization>(`/api/v1/organizations/${id}`),
  update: (id: string, body: Partial<Pick<Organization, 'name'>> & { settings?: Partial<Organization['settings']> }) => api.patch<Organization>(`/api/v1/organizations/${id}`, body),
  remove: (id: string) => api.delete(`/api/v1/organizations/${id}`),
  members: (organization_id: string) => api.get<Member[]>('/api/v1/members', { organization_id }),
  updateMember: (id: string, role: Role) => api.patch<Member>(`/api/v1/members/${id}`, { role }),
  removeMember: (id: string) => api.delete(`/api/v1/members/${id}`),
  invitations: (organization_id: string) => api.get<Invitation[]>('/api/v1/invitations', { organization_id }),
  invite: (body: { organization_id: string; email: string; role: Role }) => api.post<Invitation>('/api/v1/invitations', body),
  revokeInvite: (id: string) => api.delete(`/api/v1/invitations/${id}`),
  audit: (organization_id: string) => api.get<AuditEntry[]>('/api/v1/audit-logs', { organization_id }),
  usage: (organization_id: string, days: number) => api.get<UsageResponse>('/api/v1/dashboard/usage', { organization_id, days }),
}

export const orgKeys = {
  all: ['orgs'] as const,
  one: (id: string) => ['orgs', id] as const,
  members: (id: string) => ['orgs', id, 'members'] as const,
  invitations: (id: string) => ['orgs', id, 'invitations'] as const,
  audit: (id: string) => ['orgs', id, 'audit'] as const,
  usage: (id: string, days: number) => ['orgs', id, 'usage', days] as const,
}

export const useOrganization = (id: string | undefined) => useQuery({ queryKey: orgKeys.one(id ?? ''), queryFn: () => orgApi.get(id!), enabled: !!id })
export const useMembers = (orgId: string) => useQuery({ queryKey: orgKeys.members(orgId), queryFn: () => orgApi.members(orgId) })

export function useInvalidateOrg(orgId: string) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: orgKeys.one(orgId) })
}

export function useCreateOrganization() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: orgApi.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['session'] })
      qc.invalidateQueries({ queryKey: orgKeys.all })
    },
  })
}
