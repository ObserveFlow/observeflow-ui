import { useQuery } from '@tanstack/react-query'
import { Mail } from 'lucide-react'
import { Link, Outlet } from 'react-router'
import { Logo } from '@/components/navigation/Logo'
import { authApi } from '@/features/auth/api'
import { API_MODE } from '@/services/api/client'
import { timeAgo } from '@/lib/format'

/** Layout for sign-in, sign-up and recovery pages: no sidebar. */
export function AuthLayout() {
  return (
    <div className="flex min-h-full flex-col items-center bg-background px-4 py-10 sm:py-16">
      <Link to="/" className="mb-8">
        <Logo className="text-lg" />
      </Link>
      <div className="w-full max-w-sm">
        <Outlet />
      </div>
      {API_MODE === 'mock' && <DevMailbox />}
    </div>
  )
}

/** Mock mode has no email delivery, so emailed links are shown here instead. */
function DevMailbox() {
  const mail = useQuery({ queryKey: ['dev-mail'], queryFn: authApi.devMail, refetchInterval: 2000 })
  if (!mail.data?.length) return null
  return (
    <div className="mt-8 w-full max-w-sm rounded-lg border border-dashed border-border-strong bg-surface p-3">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-fg-muted">
        <Mail className="size-3.5" /> Demo mailbox: emails that would have been sent
      </p>
      <ul className="flex flex-col gap-1.5">
        {mail.data.slice(0, 4).map((m) => (
          <li key={m.id} className="text-[13px]">
            <Link to={m.link} className="font-medium text-primary hover:underline">
              {m.subject}
            </Link>
            <span className="text-fg-muted"> · to {m.to} · {timeAgo(m.sent_at)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function AuthCard({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-6 shadow-sm">
      <h1 className="text-lg font-semibold">{title}</h1>
      {description && <p className="mt-1 text-[13px] text-fg-muted">{description}</p>}
      <div className="mt-5">{children}</div>
    </div>
  )
}
