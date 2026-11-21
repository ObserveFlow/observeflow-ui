import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { SystemStatus } from '@/types/api'
import { Navigate, useNavigate } from 'react-router'
import { AuthCard } from '@/app/layouts/AuthLayout'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Callout } from '@/components/ui/misc'
import { PageSpinner } from '@/components/ui/spinner'
import { authApi } from './api'
import { useAuth } from './AuthProvider'
import { PasswordStrength } from './PasswordStrength'
import { useSubmit } from './useSubmit'

/** First-run setup: creates the first administrator and organization. */
export default function SetupPage() {
  const { status, loading, setSession, refresh } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [form, setForm] = useState({ name: '', email: '', password: '', organization_name: '' })
  const submit = useSubmit(authApi.setup)
  const [done, setDone] = useState(false)
  if (loading) return <PageSpinner />
  // Once this form succeeds, it navigates to onboarding itself.
  if (status?.initialized && !done) return <Navigate to="/" replace />
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))
  return (
    <AuthCard title="Set up ObserveFlow" description="Create the first administrator for this installation.">
      <Callout tone="info" className="mb-4">
        Public sign-up starts disabled. You can invite your team, or turn sign-up on, from Settings afterwards. On a server you can also run <code className="font-mono text-xs">observeflow bootstrap-admin</code>.
      </Callout>
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault()
          const r = await submit.run(form)
          if (r.ok) {
            setDone(true)
            setSession(r.value)
            qc.setQueryData<SystemStatus>(['system-status'], (prev) => (prev ? { ...prev, initialized: true } : prev))
            navigate('/onboarding?step=project', { replace: true })
            await refresh()
          }
        }}
      >
        <Field label="Your name" htmlFor="name" error={submit.fields.name}>
          <Input id="name" value={form.name} onChange={set('name')} autoFocus />
        </Field>
        <Field label="Email" htmlFor="email" error={submit.fields.email}>
          <Input id="email" type="email" value={form.email} onChange={set('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={submit.fields.password} hint="At least 10 characters.">
          <Input id="password" type="password" autoComplete="new-password" value={form.password} onChange={set('password')} />
          <PasswordStrength password={form.password} />
        </Field>
        <Field label="Organization name" htmlFor="org" error={submit.fields.organization_name}>
          <Input id="org" value={form.organization_name} onChange={set('organization_name')} placeholder="Acme Corp" />
        </Field>
        {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical">{submit.error}</Callout>}
        <Button type="submit" variant="primary" size="lg" loading={submit.busy}>
          Create administrator
        </Button>
      </form>
    </AuthCard>
  )
}
