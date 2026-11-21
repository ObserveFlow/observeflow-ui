import { cn } from '@/lib/utils'

/** A rough strength hint; the server enforces the real rules. */
export function PasswordStrength({ password }: { password: string }) {
  if (!password) return null
  let score = 0
  if (password.length >= 10) score++
  if (password.length >= 14) score++
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score++
  const label = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'][score]
  const color = ['bg-critical', 'bg-serious', 'bg-warning', 'bg-good', 'bg-good'][score]
  return (
    <div className="flex items-center gap-2" aria-live="polite">
      <div className="flex flex-1 gap-1">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cn('h-1 flex-1 rounded-full', i < Math.max(1, score) ? color : 'bg-surface-3')} />
        ))}
      </div>
      <span className="w-16 text-right text-xs text-fg-muted">{label}</span>
    </div>
  )
}
