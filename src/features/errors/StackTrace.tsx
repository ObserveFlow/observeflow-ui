import { useState } from 'react'
import type { StackFrame } from '@/types/api'
import { cn } from '@/lib/utils'

/** Innermost frame first; frames from the app's own code are emphasised. */
export function StackTrace({ frames }: { frames: StackFrame[] }) {
  const own = frames.filter((f) => f.in_project).length
  const [all, setAll] = useState(own === 0)
  const shown = all ? frames : frames.filter((f) => f.in_project)
  if (!frames.length) return <p className="text-[13px] text-fg-muted">No stack trace was captured.</p>
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-xs text-fg-muted">
        <span>
          {frames.length} frames · {own} in your code
        </span>
        {own > 0 && own < frames.length && (
          <button className="cursor-pointer font-medium text-primary hover:underline" onClick={() => setAll((x) => !x)}>
            {all ? 'Only my code' : 'Show all frames'}
          </button>
        )}
      </div>
      <ol className="overflow-hidden rounded-md border border-border font-mono text-[12.5px]">
        {shown.map((f, i) => (
          <li key={i} className={cn('flex flex-wrap items-baseline gap-x-2 border-b border-border px-3 py-1.5 last:border-0', f.in_project ? 'bg-surface' : 'bg-surface-2 text-fg-muted')}>
            <span className={cn('break-all', f.in_project && 'font-semibold text-fg')}>{f.function}</span>
            <span className="break-all text-fg-muted">
              {f.file}:{f.line}
            </span>
            {f.in_project && <span className="ml-auto rounded bg-info-soft px-1 text-[10px] font-sans font-medium text-info-text">your code</span>}
          </li>
        ))}
      </ol>
    </div>
  )
}
