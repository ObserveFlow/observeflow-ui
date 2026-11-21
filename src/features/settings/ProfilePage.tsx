import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { timeAgo } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Callout, PageHeader } from '@/components/ui/misc'
import { useToast } from '@/components/ui/toast'
import { authApi } from '@/features/auth/api'
import { useAuth } from '@/features/auth/AuthProvider'
import { PasswordStrength } from '@/features/auth/PasswordStrength'
import { useSubmit } from '@/features/auth/useSubmit'
import { RoleBadge } from '@/components/ui/domain'

export default function ProfilePage() {
  const { session, setSession } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const [name, setName] = useState(session?.user.name ?? '')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const profile = useSubmit(() => authApi.updateProfile(name))
  const password = useSubmit(() => authApi.changePassword(current, next))
  if (!session) return null
  return (
    <>
      <PageHeader title="Profile" description={session.user.email} />
      <div className="flex max-w-2xl flex-col gap-4">
        <Card>
          <CardHeader title="Your details" />
          <CardBody>
            <form
              className="flex flex-col gap-4"
              onSubmit={async (e) => {
                e.preventDefault()
                const r = await profile.run()
                if (r.ok) {
                  setSession(r.value)
                  toast.success('Profile updated')
                }
              }}
            >
              <Field label="Name" htmlFor="p-name" error={profile.fields.name}>
                <Input id="p-name" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Email" hint={session.user.email_verified ? 'Verified' : 'Not verified'}>
                <Input value={session.user.email} disabled />
              </Field>
              <div><Button type="submit" variant="primary" loading={profile.busy} disabled={name === session.user.name}>Save</Button></div>
            </form>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Change password" description="Other sessions are signed out when you change it." />
          <CardBody>
            <form
              className="flex flex-col gap-4"
              onSubmit={async (e) => {
                e.preventDefault()
                if ((await password.run()).ok) {
                  qc.invalidateQueries({ queryKey: ['auth', 'sessions'] })
                  setCurrent('')
                  setNext('')
                  toast.success('Password changed')
                }
              }}
            >
              <Field label="Current password" htmlFor="p-cur" error={password.fields.current_password}>
                <Input id="p-cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
              </Field>
              <Field label="New password" htmlFor="p-new" error={password.fields.new_password} hint="At least 10 characters.">
                <Input id="p-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
                <PasswordStrength password={next} />
              </Field>
              {password.error && !Object.keys(password.fields).length && <Callout tone="critical">{password.error}</Callout>}
              <div><Button type="submit" loading={password.busy} disabled={!current || !next}>Change password</Button></div>
            </form>
          </CardBody>
        </Card>
        <SessionsCard />
        <Card>
          <CardHeader title="Organizations" />
          <ul className="divide-y divide-border border-t border-border">
            {session.memberships.map((m) => (
              <li key={m.organization.id} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                <span className="font-medium">{m.organization.name}</span>
                <RoleBadge role={m.role} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  )
}

/** Where the user is signed in. Revoking a session signs that browser out. */
function SessionsCard() {
  const qc = useQueryClient()
  const toast = useToast()
  const sessions = useQuery({ queryKey: ['auth', 'sessions'], queryFn: authApi.sessions })
  const revoke = async (id: string) => {
    try {
      await authApi.revokeSession(id)
      toast.success('Session signed out')
      qc.invalidateQueries({ queryKey: ['auth', 'sessions'] })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  return (
    <Card>
      <CardHeader title="Sessions" description="Browsers and devices signed in to your account." />
      {sessions.error ? (
        <CardBody><Callout tone="critical">{errorMessage(sessions.error)}</Callout></CardBody>
      ) : (
        <ul className="divide-y divide-border border-t border-border" aria-label="Sessions">
          {(sessions.data ?? []).map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-medium">
                  <span className="truncate" title={s.user_agent}>{describeAgent(s.user_agent)}</span>
                  {s.current && <Badge tone="good" className="shrink-0">This browser</Badge>}
                </div>
                <div className="text-xs text-fg-muted">{s.ip || 'unknown IP'} · signed in {timeAgo(s.created_at)} · last active {timeAgo(s.last_seen_at)}</div>
              </div>
              {!s.current && <Button size="sm" onClick={() => revoke(s.id)}>Sign out</Button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/** "Chrome on Linux" from a user-agent string; the full string is in the tooltip. */
function describeAgent(ua: string): string {
  if (!ua) return 'Unknown browser'
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl\//.test(ua) ? 'curl' : null
  const os = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null
  if (!browser) return ua.length > 60 ? ua.slice(0, 57) + '…' : ua
  return os ? `${browser} on ${os}` : browser
}
