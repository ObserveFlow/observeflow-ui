import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AuthCard } from '@/app/layouts/AuthLayout'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Callout } from '@/components/ui/misc'
import { API_MODE } from '@/services/api/client'
import { DEMO_EMAIL, DEMO_PASSWORD } from '@/services/mock/seed'
import { authApi } from './api'
import { useAuth } from './AuthProvider'
import { useSubmit } from './useSubmit'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { setSession, status } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const qc = useQueryClient()
  const submit = useSubmit(authApi.login)
  const next = params.get('next')
  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const r = await submit.run({ email, password })
    if (r.ok) {
      setSession(r.value)
      navigate(next && next.startsWith('/') ? next : '/', { replace: true })
    }
  }
  return (
    <AuthCard title="Sign in to ObserveFlow" description="Monitor errors, logs and traces from your own infrastructure.">
      {params.get('reset') === '1' && <Callout tone="good" className="mb-4" title="Password changed">Sign in with your new password.</Callout>}
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Email" htmlFor="email" error={submit.fields.email}>
          <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </Field>
        <Field
          label={
            <span className="flex w-full justify-between">
              Password
              <Link to="/forgot-password" className="text-xs font-normal text-primary hover:underline">
                Forgot password?
              </Link>
            </span>
          }
          htmlFor="password"
        >
          <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        {submit.error && <Callout tone="critical">{submit.error}</Callout>}
        <Button type="submit" variant="primary" size="lg" loading={submit.busy}>
          Sign in
        </Button>
      </form>
      {status?.public_signup && (
        <p className="mt-5 text-center text-[13px] text-fg-muted">
          New here?{' '}
          <Link to="/signup" className="font-medium text-primary hover:underline">
            Create an account
          </Link>
        </p>
      )}
      {status?.owner_signup_allowed && (
        <p className="mt-5 text-center text-[13px] text-fg-muted">
          Setting up a new installation?{' '}
          <Link to="/setup" className="font-medium text-primary hover:underline">
            Create owner account
          </Link>
        </p>
      )}
      {API_MODE === 'mock' && (
        <div className="mt-5 border-t border-border pt-4">
          <Callout tone="info" title="Demo mode">
            <p>
              This UI is running against an in-browser demo backend.{' '}
              <button
                type="button"
                className="cursor-pointer font-medium text-primary hover:underline"
                onClick={() => {
                  setEmail(DEMO_EMAIL)
                  setPassword(DEMO_PASSWORD)
                }}
              >
                Use the demo account
              </button>
            </p>
            <p className="mt-1 text-xs">
              Reset:{' '}
              <button type="button" className="cursor-pointer underline" onClick={async () => { await authApi.devReset('demo'); await qc.invalidateQueries(); }}>
                demo data
              </button>{' '}
              ·{' '}
              <button type="button" className="cursor-pointer underline" onClick={async () => { await authApi.devReset('fresh'); await qc.invalidateQueries(); navigate('/setup') }}>
                empty install (first-admin setup)
              </button>
            </p>
          </Callout>
        </div>
      )}
    </AuthCard>
  )
}
