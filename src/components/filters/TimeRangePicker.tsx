import { Calendar, ChevronDown } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTimeRange } from '@/hooks/useTimeRange'
import { PRESETS, rangeLabel } from '@/lib/time-range'
import { cn } from '@/lib/utils'

function toLocalInput(t: number) {
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60_000)
  return d.toISOString().slice(0, 16)
}

export function TimeRangePicker() {
  const [range, setRange] = useTimeRange()
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(toLocalInput(range.from))
  const [to, setTo] = useState(toLocalInput(range.to))
  const invalid = !from || !to || new Date(from) >= new Date(to)
  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) {
          setFrom(toLocalInput(range.from))
          setTo(toLocalInput(range.to))
        }
      }}
    >
      <Popover.Trigger asChild>
        <Button aria-label="Time range">
          <Calendar />
          <span className="max-w-56 truncate">{rangeLabel(range)}</span>
          <ChevronDown className="text-fg-muted" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={4} className="z-50 w-72 rounded-md border border-border bg-surface p-1 shadow-lg">
          {PRESETS.map((p) => (
            <button
              key={p.value}
              className={cn('flex w-full cursor-pointer items-center rounded px-2 py-1.5 text-left text-sm hover:bg-surface-2', range.preset === p.value && 'font-medium text-primary')}
              onClick={() => {
                setRange(p.value)
                setOpen(false)
              }}
            >
              {p.label}
            </button>
          ))}
          <div className="mt-1 border-t border-border p-2">
            <p className="mb-2 text-xs font-medium text-fg-muted">Custom range</p>
            <div className="flex flex-col gap-2">
              <label className="text-xs text-fg-secondary">
                From
                <Input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1" />
              </label>
              <label className="text-xs text-fg-secondary">
                To
                <Input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1" />
              </label>
              <Button
                variant="primary"
                size="sm"
                disabled={invalid}
                onClick={() => {
                  setRange('custom', new Date(from).getTime(), new Date(to).getTime())
                  setOpen(false)
                }}
              >
                Apply
              </Button>
            </div>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
