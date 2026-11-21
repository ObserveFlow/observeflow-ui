import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, type ReactNode } from 'react'
import { ApiError } from '@/services/api/errors'
import type { Session, SystemStatus } from '@/types/api'
import { authApi } from './api'

interface AuthState {
  session: Session | null
  status: SystemStatus | undefined
  loading: boolean
  setSession: (s: Session | null) => void
  refresh: () => Promise<unknown>
  logout: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)
export const SESSION_KEY = ['session'] as const

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const status = useQuery({ queryKey: ['system-status'], queryFn: authApi.status, staleTime: 60_000 })
  const session = useQuery({
    queryKey: SESSION_KEY,
    queryFn: async () => {
      try {
        return await authApi.me()
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null
        throw e
      }
    },
    staleTime: 5 * 60_000,
  })
  const setSession = useCallback((s: Session | null) => qc.setQueryData(SESSION_KEY, s), [qc])
  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } finally {
      await qc.cancelQueries()
      // Clear the session first, so nothing renders with the old one, then drop everything it could read.
      qc.setQueryData(SESSION_KEY, null)
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] && q.queryKey[0] !== 'system-status' })
    }
  }, [qc])
  return (
    <Ctx.Provider
      value={{
        session: session.data ?? null,
        status: status.data,
        loading: session.isPending || status.isPending,
        setSession,
        refresh: () => Promise.all([session.refetch(), status.refetch()]),
        logout,
      }}
    >
      {children}
    </Ctx.Provider>
  )
}

export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuth outside AuthProvider')
  return c
}
