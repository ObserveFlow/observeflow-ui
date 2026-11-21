import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/services/api/client'
import type { AuditEntry, CreatedInvitation, Invitation, ItemList, Member, Organization, Role, UsageResponse } from '@/types/api'

const o = (org: string) => `/api/v1/orgs/${org}`

export const orgApi = {
  list: async () => (await api.get<ItemList<Organization & { role: Role }>>('/api/v1/orgs')).items,
  create: (name: string) => api.post<Organization>('/api/v1/orgs', { name }),
  get: (org: string) => api.get<Organization & { role: Role }>(o(org)),
  update: (org: string, body: { name?: string; settings?: Partial<Organization['settings']> }) => api.patch<Organization>(o(org), body),
  /** confirm must be the organization's slug. */
  remove: (org: string, confirm: string) => api.request<void>('DELETE', o(org), { confirm }),
  members: async (org: string) => (await api.get<ItemList<Member>>(`${o(org)}/members`)).items,
  updateMember: (org: string, userId: string, role: Role) => api.patch<Member>(`${o(org)}/members/${userId}`, { role }),
  removeMember: (org: string, userId: string) => api.delete(`${o(org)}/members/${userId}`),
  invitations: async (org: string) => (await api.get<ItemList<Invitation>>(`${o(org)}/invitations`)).items,
  invite: (org: string, body: { email: string; role: Role }) => api.post<CreatedInvitation>(`${o(org)}/invitations`, body),
  revokeInvite: (org: string, id: string) => api.delete(`${o(org)}/invitations/${id}`),
  audit: async (org: string) => (await api.get<ItemList<AuditEntry>>(`${o(org)}/audit-log`, { limit: 100 })).items,
  usage: (org: string, days: number) => api.get<UsageResponse>(`${o(org)}/usage`, { days }),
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
