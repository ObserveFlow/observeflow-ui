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

export default function SignupPage() {
  const [params] = useSearchParams()
  const invitation = params.get('invitation') ?? undefined
  const [name, setName] = useState('')
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [password, setPassword] = useState('')
  const { setSession, status } = useAuth()
  const navigate = useNavigate()
  const submit = useSubmit(authApi.signup)

  if (status && !status.public_signup && !invitation) {
    return (
      <AuthCard title="Sign-up is disabled">
        <p className="text-[13px] text-fg-secondary">This ObserveFlow installation only accepts new users by invitation. Ask an administrator of your organization to invite you.</p>
        <Button asChild className="mt-4 w-full">
          <Link to="/login">Back to sign in</Link>
        </Button>
      </AuthCard>
    )
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const r = await submit.run({ name, email, password, invitation_token: invitation })
    if (r.ok) {
      setSession(r.value)
      navigate(r.value.user.email_verified ? '/' : '/verify-email', { replace: true })
    }
  }
  return (
    <AuthCard title="Create your account" description={invitation ? 'Finish creating your account to join your team.' : 'Start monitoring your services in a few minutes.'}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Full name" htmlFor="name" error={submit.fields.name}>
          <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="Work email" htmlFor="email" error={submit.fields.email}>
          <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} readOnly={!!params.get('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={submit.fields.password} hint="At least 10 characters.">
          <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <PasswordStrength password={password} />
        </Field>
        {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical">{submit.error}</Callout>}
        <Button type="submit" variant="primary" size="lg" loading={submit.busy}>
          Create account
        </Button>
      </form>
      <p className="mt-5 text-center text-[13px] text-fg-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </AuthCard>
  )
}
