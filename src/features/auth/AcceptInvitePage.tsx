import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AuthCard } from '@/app/layouts/AuthLayout'
import { Button } from '@/components/ui/button'
import { Callout } from '@/components/ui/misc'
import { Spinner } from '@/components/ui/spinner'
import { errorMessage } from '@/services/api/errors'
import { authApi } from './api'
import { useAuth } from './AuthProvider'
import { useSubmit } from './useSubmit'

export default function AcceptInvitePage() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const { session, setSession, logout } = useAuth()
  const navigate = useNavigate()
  const invite = useQuery({ queryKey: ['invite', token], queryFn: () => authApi.lookupInvite(token), enabled: !!token, retry: false })
  const accept = useSubmit(authApi.acceptInvite)

  if (invite.isPending)
    return (
      <AuthCard title="Loading invitation">
        <Spinner />
      </AuthCard>
    )
  if (invite.isError || !invite.data)
    return (
      <AuthCard title="Invitation unavailable">
        <Callout tone="critical">{invite.error ? errorMessage(invite.error) : 'This invitation link is invalid.'}</Callout>
        <Button asChild className="mt-4 w-full">
          <Link to="/">Go to ObserveFlow</Link>
        </Button>
      </AuthCard>
    )
  const inv = invite.data
  const next = encodeURIComponent(`/accept-invite?token=${token}`)
  return (
    <AuthCard title={`Join ${inv.organization.name}`} description={`${inv.invited_by} invited ${inv.email} to join as ${inv.role}.`}>
      {!session ? (
        <div className="flex flex-col gap-2">
          <Button asChild variant="primary">
            <Link to={`/signup?invitation=${token}&email=${encodeURIComponent(inv.email)}`}>Create an account</Link>
          </Button>
          <Button asChild>
            <Link to={`/login?next=${next}`}>I already have an account</Link>
          </Button>
        </div>
      ) : session.user.email !== inv.email ? (
        <>
          <Callout tone="warning">
            You are signed in as {session.user.email}, but this invitation is for {inv.email}.
          </Callout>
          <Button
            className="mt-4 w-full"
            onClick={async () => {
              await logout()
              navigate(`/login?next=${next}`)
            }}
          >
            Switch account
          </Button>
        </>
      ) : (
        <>
          {accept.error && <Callout tone="critical" className="mb-3">{accept.error}</Callout>}
          <Button
            variant="primary"
            className="w-full"
            loading={accept.busy}
            onClick={async () => {
              const r = await accept.run(token)
              if (r.ok) {
                setSession(r.value)
                navigate(`/o/${inv.organization.id}`)
              }
            }}
          >
            Accept and join {inv.organization.name}
          </Button>
        </>
      )}
    </AuthCard>
  )
}
