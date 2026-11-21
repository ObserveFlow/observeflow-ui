import { useState } from 'react'
import { Link } from 'react-router'
import { AuthCard } from '@/app/layouts/AuthLayout'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Callout } from '@/components/ui/misc'
import { authApi } from './api'
import { useSubmit } from './useSubmit'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const submit = useSubmit(authApi.forgotPassword)
  return (
    <AuthCard title="Reset your password" description="Enter your email and we'll send you a link to choose a new password.">
      {sent ? (
        <Callout tone="good" title="Check your inbox">
          If an account exists for {email}, a reset link is on its way. The link expires in one hour.
        </Callout>
      ) : (
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault()
            if ((await submit.run(email)).ok) setSent(true)
          }}
        >
          <Field label="Email" htmlFor="email" error={submit.fields.email}>
            <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Button type="submit" variant="primary" size="lg" loading={submit.busy}>
            Send reset link
          </Button>
        </form>
      )}
      <p className="mt-5 text-center text-[13px]">
        <Link to="/login" className="font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthCard>
  )
}
