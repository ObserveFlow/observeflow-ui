import { api } from '@/services/api/client'
import type { DevMail, Session, SystemStatus } from '@/types/api'

export const authApi = {
  status: () => api.get<SystemStatus>('/api/v1/system/status'),
  me: () => api.get<Session>('/api/v1/auth/me'),
  login: (body: { email: string; password: string }) => api.post<Session>('/api/v1/auth/login', body),
  signup: (body: { name: string; email: string; password: string; invitation_token?: string }) => api.post<Session>('/api/v1/auth/signup', body),
  setup: (body: { name: string; email: string; password: string; organization_name: string }) => api.post<Session>('/api/v1/setup', body),
  logout: () => api.post<void>('/api/v1/auth/logout'),
  verifyEmail: (token: string) => api.post<{ verified: boolean }>('/api/v1/auth/verify-email', { token }),
  resendVerification: () => api.post<void>('/api/v1/auth/resend-verification'),
  forgotPassword: (email: string) => api.post<void>('/api/v1/auth/forgot-password', { email }),
  resetPassword: (token: string, password: string) => api.post<void>('/api/v1/auth/reset-password', { token, password }),
  updateProfile: (name: string) => api.patch<Session>('/api/v1/auth/me', { name }),
  changePassword: (current_password: string, new_password: string) => api.post<void>('/api/v1/auth/change-password', { current_password, new_password }),
  updateSystem: (body: { public_signup: boolean }) => api.patch<{ public_signup: boolean }>('/api/v1/system/settings', body),
  lookupInvite: (token: string) => api.get<{ email: string; role: string; organization: { id: string; name: string }; invited_by: string }>('/api/v1/invitations/lookup', { token }),
  acceptInvite: (token: string) => api.post<Session>('/api/v1/invitations/accept', { token }),
  devMail: () => api.get<DevMail[]>('/api/v1/dev/mail'),
  devReset: (mode: 'demo' | 'fresh') => api.post<void>('/api/v1/dev/reset', { mode }),
}
