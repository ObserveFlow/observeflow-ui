import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AuthCard } from '@/app/layouts/AuthLayout'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Callout } from '@/components/ui/misc'
import { authApi } from './api'
import { useAuth } from './AuthProvider'
import { PasswordStrength } from './PasswordStrength'
import { useSubmit } from './useSubmit'

export default function ResetPasswordPage() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const navigate = useNavigate()
  const { setSession } = useAuth()
  const submit = useSubmit(authApi.resetPassword)
  if (!token)
    return (
      <AuthCard title="Invalid reset link">
        <Callout tone="critical">This link is missing its token. Request a new one.</Callout>
        <Button asChild className="mt-4 w-full">
          <Link to="/forgot-password">Request a new link</Link>
        </Button>
      </AuthCard>
    )
  const mismatch = confirm.length > 0 && confirm !== password
  return (
    <AuthCard title="Choose a new password" description="Signing in again is required on all your devices afterwards.">
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault()
          if (mismatch) return
          if ((await submit.run(token, password)).ok) {
            setSession(null)
            navigate('/login?reset=1', { replace: true })
          }
        }}
      >
        <Field label="New password" htmlFor="password" error={submit.fields.password} hint="At least 10 characters.">
          <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          <PasswordStrength password={password} />
        </Field>
        <Field label="Confirm password" htmlFor="confirm" error={mismatch ? 'Passwords do not match' : undefined}>
          <Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical">{submit.error}</Callout>}
        <Button type="submit" variant="primary" size="lg" loading={submit.busy} disabled={mismatch || !password}>
          Change password
        </Button>
      </form>
    </AuthCard>
  )
}
