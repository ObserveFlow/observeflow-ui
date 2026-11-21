import { api } from '@/services/api/client'
import type { DevMail, InvitationInfo, ItemList, Session, SessionInfo, SystemStatus } from '@/types/api'

export const authApi = {
  status: () => api.get<SystemStatus>('/api/v1/system/status'),
  me: () => api.get<Session>('/api/v1/auth/me'),
  login: (body: { email: string; password: string }) => api.post<Session>('/api/v1/auth/login', body),
  signup: (body: { name: string; email: string; password: string; invitation_token?: string }) => api.post<Session>('/api/v1/auth/signup', body),
  setup: (body: { name: string; email: string; password: string; organization_name: string }) => api.post<Session>('/api/v1/setup', body),
  logout: () => api.post<void>('/api/v1/auth/logout'),
  verifyEmail: (token: string) => api.post<void>('/api/v1/auth/verify-email', { token }),
  resendVerification: () => api.post<void>('/api/v1/auth/verify-email/resend'),
  forgotPassword: (email: string) => api.post<void>('/api/v1/auth/password-reset', { email }),
  resetPassword: (token: string, password: string) => api.post<void>('/api/v1/auth/password-reset/complete', { token, password }),
  updateProfile: (name: string) => api.patch<Session>('/api/v1/auth/me', { name }),
  changePassword: (current_password: string, new_password: string) => api.post<void>('/api/v1/auth/password', { current_password, new_password }),
  sessions: async () => (await api.get<ItemList<SessionInfo>>('/api/v1/auth/sessions')).items,
  revokeSession: (id: string) => api.delete(`/api/v1/auth/sessions/${id}`),
  updateSystem: (body: { public_signup: boolean }) => api.patch<SystemStatus>('/api/v1/system/settings', body),
  lookupInvite: (token: string) => api.get<InvitationInfo>(`/api/v1/invitations/${encodeURIComponent(token)}`),
  acceptInvite: (token: string) => api.post<Session>(`/api/v1/invitations/${encodeURIComponent(token)}/accept`),
  // Demo backend only.
  devMail: () => api.get<DevMail[]>('/api/v1/dev/mail'),
  devReset: (mode: 'demo' | 'fresh') => api.post<void>('/api/v1/dev/reset', { mode }),
}
