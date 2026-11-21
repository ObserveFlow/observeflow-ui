import { useState } from 'react'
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
