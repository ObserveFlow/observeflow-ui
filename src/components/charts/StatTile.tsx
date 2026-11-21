import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/misc'
import { percentChange } from '@/lib/format'
import { cn } from '@/lib/utils'

/** A headline number with its change against the previous period. */
export function StatTile({
  label,
  value,
  current,
  previous,
  higherIsBad,
  loading,
  hint,
}: {
  label: string
  value: ReactNode
  current?: number
  previous?: number
  higherIsBad?: boolean
  loading?: boolean
  hint?: string
}) {
  const change = current !== undefined && previous !== undefined ? percentChange(current, previous) : null
  const flat = change !== null && Math.abs(change) < 1
  const worse = change !== null && !flat && (higherIsBad ? change > 0 : change < 0)
  const Icon = flat || change === null ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <div className="rounded-lg border border-border bg-surface px-4 py-3">
      <p className="text-xs font-medium text-fg-muted" title={hint}>
        {label}
      </p>
      {loading ? <Skeleton className="mt-2 h-7 w-24" /> : <p className="mt-1 text-2xl font-semibold tracking-tight tabular">{value}</p>}
      <div className="mt-1 flex items-center gap-1 text-xs whitespace-nowrap text-fg-muted">
        {loading ? (
          <Skeleton className="h-3 w-20" />
        ) : change === null ? (
          'no previous data'
        ) : (
          <>
            <Icon className={cn('size-3.5', !flat && (worse ? 'text-critical-text' : 'text-good-text'))} aria-hidden />
            <span className={cn('font-medium tabular', !flat && (worse ? 'text-critical-text' : 'text-good-text'))}>{flat ? 'no change' : `${change > 0 ? '+' : ''}${change.toFixed(1)}%`}</span>
            <span className="truncate" title="Compared with the previous period of the same length">vs prev. period</span>
          </>
        )}
      </div>
    </div>
  )
}
