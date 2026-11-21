import { useQueryClient } from '@tanstack/react-query'
import { MailCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AuthCard } from '@/app/layouts/AuthLayout'
import { Button } from '@/components/ui/button'
import { Callout } from '@/components/ui/misc'
import { Spinner } from '@/components/ui/spinner'
import { errorMessage } from '@/services/api/errors'
import { authApi } from './api'
import { SESSION_KEY, useAuth } from './AuthProvider'

export default function VerifyEmailPage() {
  const [params] = useSearchParams()
  const token = params.get('token')
  const { session, logout } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [state, setState] = useState<'idle' | 'verifying' | 'done' | 'error'>(token ? 'verifying' : 'idle')
  const [error, setError] = useState('')
  const [resent, setResent] = useState(false)
  const ran = useRef(false)

  useEffect(() => {
    if (!token || ran.current) return
    ran.current = true
    authApi
      .verifyEmail(token)
      .then(async () => {
        setState('done')
        await qc.invalidateQueries({ queryKey: SESSION_KEY })
      })
      .catch((e) => {
        setState('error')
        setError(errorMessage(e))
      })
  }, [token, qc])

  if (state === 'verifying')
    return (
      <AuthCard title="Verifying your email">
        <div className="flex items-center gap-2 text-fg-muted">
          <Spinner /> One moment…
        </div>
      </AuthCard>
    )
  if (state === 'done')
    return (
      <AuthCard title="Email verified">
        <Callout tone="good">Your email address is confirmed.</Callout>
        <Button variant="primary" className="mt-4 w-full" onClick={() => navigate(session ? '/' : '/login')}>
          Continue
        </Button>
      </AuthCard>
    )
  return (
    <AuthCard title="Check your inbox" description={session ? <>We sent a verification link to <b>{session.user.email}</b>.</> : 'Open the verification link we emailed you.'}>
      {state === 'error' && (
        <Callout tone="critical" className="mb-4">
          {error}
        </Callout>
      )}
      <div className="flex items-center gap-3 rounded-md bg-surface-2 p-3 text-[13px] text-fg-secondary">
        <MailCheck className="size-5 shrink-0 text-primary" />
        You need to verify your email address before you can create an organization or join a team.
      </div>
      {session && (
        <div className="mt-4 flex flex-col gap-2">
          <Button
            disabled={resent}
            onClick={async () => {
              await authApi.resendVerification()
              setResent(true)
            }}
          >
            {resent ? 'Sent. Check your inbox' : 'Resend verification email'}
          </Button>
          <Button
            variant="ghost"
            onClick={async () => {
              await logout()
              navigate('/login')
            }}
          >
            Sign in with a different account
          </Button>
        </div>
      )}
      {!session && (
        <Button asChild className="mt-4 w-full">
          <Link to="/login">Back to sign in</Link>
        </Button>
      )}
    </AuthCard>
  )
}
