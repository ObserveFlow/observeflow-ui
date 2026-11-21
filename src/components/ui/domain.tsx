import { CircleAlert, CircleCheck, CircleDashed, CircleMinus, CircleX, TriangleAlert } from 'lucide-react'
import type { IssueStatus, Language, LogSeverity, ServiceHealth } from '@/types/api'
import { cn } from '@/lib/utils'
import { Badge } from './badge'

const SEV: Record<LogSeverity, { tone: 'neutral' | 'info' | 'warning' | 'critical' | 'serious'; label: string }> = {
  debug: { tone: 'neutral', label: 'DEBUG' },
  info: { tone: 'info', label: 'INFO' },
  warn: { tone: 'warning', label: 'WARN' },
  error: { tone: 'critical', label: 'ERROR' },
  fatal: { tone: 'serious', label: 'FATAL' },
}

export function SeverityBadge({ severity, className }: { severity: LogSeverity; className?: string }) {
  const s = SEV[severity]
  return (
    <Badge tone={s.tone} className={cn('w-[52px] justify-center font-mono text-[11px]', className)}>
      {s.label}
    </Badge>
  )
}

export function IssueStatusBadge({ status }: { status: IssueStatus }) {
  if (status === 'resolved')
    return (
      <Badge tone="good">
        <CircleCheck /> Resolved
      </Badge>
    )
  if (status === 'ignored')
    return (
      <Badge tone="neutral">
        <CircleMinus /> Ignored
      </Badge>
    )
  return (
    <Badge tone="warning">
      <CircleAlert /> Unresolved
    </Badge>
  )
}

export function HealthBadge({ status }: { status: ServiceHealth['status'] }) {
  switch (status) {
    case 'healthy':
      return (
        <Badge tone="good">
          <CircleCheck /> Healthy
        </Badge>
      )
    case 'degraded':
      return (
        <Badge tone="warning">
          <TriangleAlert /> Degraded
        </Badge>
      )
    case 'critical':
      return (
        <Badge tone="critical">
          <CircleX /> Critical
        </Badge>
      )
    default:
      return (
        <Badge tone="neutral">
          <CircleDashed /> No data
        </Badge>
      )
  }
}

export const LANGUAGES: Array<{ value: Language; label: string; frameworks: string[] }> = [
  { value: 'go', label: 'Go', frameworks: ['net/http', 'gin', 'echo', 'chi', 'fiber', 'grpc'] },
  { value: 'react', label: 'React', frameworks: ['vite', 'create-react-app', 'next.js', 'remix'] },
  { value: 'javascript', label: 'JavaScript (browser)', frameworks: ['vanilla', 'vue', 'svelte', 'angular', 'next.js'] },
  { value: 'node', label: 'Node.js', frameworks: ['express', 'fastify', 'nestjs', 'koa', 'bullmq'] },
  { value: 'python', label: 'Python', frameworks: ['fastapi', 'django', 'flask', 'celery'] },
  { value: 'php', label: 'PHP', frameworks: ['laravel', 'symfony', 'wordpress'] },
  { value: 'java', label: 'Java', frameworks: ['spring-boot', 'quarkus', 'micronaut'] },
  { value: 'other', label: 'Other / HTTP API', frameworks: [] },
]

export const languageLabel = (l: Language) => LANGUAGES.find((x) => x.value === l)?.label ?? l

const LANG_ABBR: Record<Language, string> = { go: 'Go', react: 'Re', javascript: 'JS', node: 'No', python: 'Py', php: 'PHP', java: 'Jv', other: '•' }

export function LanguageTag({ language, className }: { language: Language; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[13px] text-fg-secondary', className)}>
      <span aria-hidden className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-surface-2 px-1 font-mono text-[10px] font-semibold text-fg-secondary">
        {LANG_ABBR[language]}
      </span>
      {languageLabel(language)}
    </span>
  )
}

export function RoleBadge({ role }: { role: string }) {
  return (
    <Badge tone={role === 'owner' ? 'info' : 'outline'} className="capitalize">
      {role}
    </Badge>
  )
}
