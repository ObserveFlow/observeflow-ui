import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { ToastProvider } from '@/components/ui/toast'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { ApiError } from '@/services/api/errors'
import { ThemeProvider } from './ThemeProvider'

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(() => {
    // A 401 from any API call means the session ended (expired, revoked or signed out elsewhere).
    const onError = (err: unknown, key?: readonly unknown[]) => {
      if (err instanceof ApiError && err.status === 401 && key?.[0] !== 'session') c.setQueryData(['session'], null)
    }
    const c: QueryClient = new QueryClient({
        queryCache: new QueryCache({ onError: (err, query) => onError(err, query.queryKey) }),
        mutationCache: new MutationCache({ onError: (err) => onError(err, ['mutation']) }),
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
          },
        },
      })
    return c
  })
  return (
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <ToastProvider>
          <AuthProvider>{children}</AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}
