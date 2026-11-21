import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Bug, ChevronDown, ChevronRight, CircleX, ScrollText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useProject } from '@/app/providers/WorkspaceContext'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SeverityBadge } from '@/components/ui/domain'
import { CopyButton, EmptyState, KeyValue, Mono, Skeleton } from '@/components/ui/misc'
import { PageSpinner } from '@/components/ui/spinner'
import { telemetryApi } from '@/features/telemetry/api'
import { useServiceColor } from '@/hooks/useServiceColor'
import { formatDateTime, formatDuration, formatTimestampPrecise } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import { cn } from '@/lib/utils'
import type { Span, Trace } from '@/types/api'
import { buildTree, flatten, selfTime, traceBounds, type SpanNode } from './tree'

export default function TraceDetailPage() {
  const { traceId = '' } = useParams()
  const { project, p } = useProject()
  const [params, setParams] = useSearchParams()
  const trace = useQuery({ queryKey: ['trace', traceId], queryFn: () => telemetryApi.trace(traceId, { org_id: project.organization_id, project_id: project.id }) })
  const selectedId = params.get('span')
  const select = (id: string) =>
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev)
        n.set('span', id)
        return n
      },
      { replace: true },
    )

  if (trace.isPending) return <PageSpinner label="Loading trace" />
  if (trace.isError)
    return (
      <EmptyState title="Trace not found" action={<Button asChild><Link to={p('traces')}>Back to traces</Link></Button>}>
        {errorMessage(trace.error)}
      </EmptyState>
    )
  return <TraceView trace={trace.data} selectedId={selectedId} onSelect={select} />
}

function TraceView({ trace, selectedId, onSelect }: { trace: Trace; selectedId: string | null; onSelect: (id: string) => void }) {
  const { p, project } = useProject()
  const color = useServiceColor()
  const roots = useMemo(() => buildTree(trace.spans), [trace.spans])
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const rows = useMemo(() => flatten(roots, collapsed), [roots, collapsed])
  const bounds = useMemo(() => traceBounds(trace.spans), [trace.spans])
  const root = roots[0]?.span
  const services = [...new Set(trace.spans.map((s) => s.service))]
  const selected = rows.find((r) => r.span.span_id === selectedId) ?? flatten(roots, new Set()).find((r) => r.span.span_id === selectedId) ?? null
  const errorSpans = trace.spans.filter((s) => s.status === 'error' && s.status_message)
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const ticks = [0, 0.25, 0.5, 0.75, 1]

  return (
    <>
      <Link to={p('traces')} className="mb-3 inline-flex items-center gap-1 text-[13px] text-fg-muted hover:text-fg">
        <ArrowLeft className="size-3.5" /> Traces
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">{root?.name ?? 'Trace'}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-fg-muted">
            <span className="inline-flex items-center gap-1">
              <Mono>{trace.trace_id}</Mono>
              <CopyButton value={trace.trace_id} label="Copy trace ID" />
            </span>
            · {root && formatDateTime(root.start)} · {root?.environment}
          </p>
        </div>
        <Button asChild>
          <Link to={p(`logs?trace_id=${trace.trace_id}&range=7d`)}>
            <ScrollText /> All logs for this trace
          </Link>
        </Button>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Duration', formatDuration(bounds.duration)],
          ['Spans', String(trace.spans.length)],
          ['Services', String(services.length)],
          ['Errors', String(errorSpans.length)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg border border-border bg-surface px-4 py-2.5">
            <p className="text-xs text-fg-muted">{k}</p>
            <p className={cn('text-lg font-semibold tabular', k === 'Errors' && v !== '0' && 'text-critical-text')}>{v}</p>
          </div>
        ))}
      </div>

      {trace.errors.length > 0 && (
        <Card className="mb-4 border-critical/40">
          <ul className="divide-y divide-border">
            {trace.errors.map((e) => (
              <li key={e.event_id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13px]">
                <Bug className="size-4 text-critical-text" />
                <span className="min-w-0 flex-1 truncate">
                  <b>{e.error_type}</b> <span className="text-fg-secondary">{e.message}</span>
                </span>
                {e.span_id && (
                  <Button size="sm" variant="ghost" onClick={() => onSelect(e.span_id!)}>
                    Show span
                  </Button>
                )}
                <Button size="sm" asChild>
                  <Link to={p(`errors/${e.issue_id}`)}>Open error</Link>
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-4 2xl:grid-cols-[1fr_420px]">
        <Card className="min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-2 text-xs text-fg-secondary">
            {services.map((s, i) => (
              <span key={s} className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm" style={{ background: color(s, i) }} />
                {s}
              </span>
            ))}
          </div>
          <div className="overflow-x-auto">
            <div className="min-w-[760px]">
              <div className="grid grid-cols-[minmax(260px,38%)_1fr] border-b border-border bg-surface-2 text-[11px] text-fg-muted">
                <div className="px-3 py-1.5">Span</div>
                <div className="relative h-7">
                  {ticks.map((t) => (
                    <span key={t} className="absolute top-1.5 -translate-x-1/2 tabular" style={{ left: `calc(${t * 100}% ${t === 0 ? '+ 14px' : t === 1 ? '- 22px' : ''})` }}>
                      {formatDuration(bounds.duration * t)}
                    </span>
                  ))}
                </div>
              </div>
              <div role="tree" aria-label="Spans">
                {rows.map((n) => (
                  <SpanRow
                    key={n.span.span_id}
                    node={n}
                    bounds={bounds}
                    color={color(n.span.service, services.indexOf(n.span.service))}
                    selected={n.span.span_id === selectedId}
                    collapsed={collapsed.has(n.span.span_id)}
                    onToggle={() => toggle(n.span.span_id)}
                    onSelect={() => onSelect(n.span.span_id)}
                  />
                ))}
              </div>
            </div>
          </div>
        </Card>
        <Card className="2xl:sticky 2xl:top-4 2xl:self-start">
          {selected ? (
            <SpanPanel node={selected} trace={trace} orgId={project.organization_id} projectId={project.id} start={bounds.start} />
          ) : (
            <EmptyState title="Select a span" className="py-16">Click a row in the timeline to see its attributes, errors and logs.</EmptyState>
          )}
        </Card>
      </div>
    </>
  )
}

function SpanRow({ node, bounds, color, selected, collapsed, onToggle, onSelect }: { node: SpanNode; bounds: { start: number; duration: number }; color: string; selected: boolean; collapsed: boolean; onToggle: () => void; onSelect: () => void }) {
  const s = node.span
  const left = ((s.start - bounds.start) / bounds.duration) * 100
  const width = Math.max(0.3, (s.duration_ms / bounds.duration) * 100)
  const err = s.status === 'error'
  return (
    <div
      role="treeitem"
      aria-selected={selected}
      aria-expanded={node.children.length ? !collapsed : undefined}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onSelect()
        if ((e.key === 'ArrowLeft' && !collapsed) || (e.key === 'ArrowRight' && collapsed)) node.children.length && onToggle()
      }}
      className={cn('grid cursor-pointer grid-cols-[minmax(260px,38%)_1fr] border-b border-border text-[13px] last:border-0 hover:bg-surface-2 focus-visible:bg-surface-2', selected && 'bg-info-soft hover:bg-info-soft')}
    >
      <div className="flex min-w-0 items-center gap-1 py-1.5 pr-2" style={{ paddingLeft: 8 + node.depth * 14 }}>
        {node.children.length ? (
          <button
            className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded text-fg-muted hover:bg-surface-3"
            onClick={(e) => {
              e.stopPropagation()
              onToggle()
            }}
            aria-label={collapsed ? 'Expand' : 'Collapse'}
          >
            {collapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </button>
        ) : (
          <span className="size-4 shrink-0" />
        )}
        <span className="h-4 w-1 shrink-0 rounded-sm" style={{ background: color }} />
        <span className="truncate">
          <span className="text-fg-muted">{s.service}</span> <span className={cn('font-medium', err && 'text-critical-text')}>{s.name}</span>
        </span>
        {err && <CircleX className="size-3.5 shrink-0 text-critical-text" aria-label="Error" />}
        {collapsed && <span className="shrink-0 text-xs text-fg-muted">+{countDescendants(node)}</span>}
      </div>
      <div className="relative py-1.5 pr-14">
        <div className="relative h-5">
          <div
            className={cn('absolute top-0.5 h-4 rounded-[3px]', err && 'ring-2 ring-critical ring-offset-1 ring-offset-surface')}
            style={{ left: `${left}%`, width: `${width}%`, background: color, minWidth: 2 }}
            title={`${s.name}: ${formatDuration(s.duration_ms)}`}
          />
          <span className="absolute top-0.5 text-xs whitespace-nowrap text-fg-secondary tabular" style={{ left: `calc(${Math.min(left + width, 100)}% + 6px)` }}>
            {formatDuration(s.duration_ms)}
          </span>
        </div>
      </div>
    </div>
  )
}

function countDescendants(n: SpanNode): number {
  return n.children.reduce((a, c) => a + 1 + countDescendants(c), 0)
}

function SpanPanel({ node, trace, orgId, projectId, start }: { node: SpanNode; trace: Trace; orgId: string; projectId: string; start: number }) {
  const { p } = useProject()
  const s: Span = node.span
  const errors = trace.errors.filter((e) => e.span_id === s.span_id)
  const logs = useQuery({
    queryKey: ['span-logs', trace.trace_id, s.span_id],
    queryFn: () => telemetryApi.logs({ org_id: orgId, project_id: projectId, from: s.start - 3_600_000, to: s.start + s.duration_ms + 3_600_000, trace_id: trace.trace_id, span_id: s.span_id, limit: 50 }),
  })
  return (
    <div>
      <div className="border-b border-border px-4 py-3">
        <p className="text-xs text-fg-muted">{s.service}</p>
        <h2 className="text-[15px] font-semibold break-words">{s.name}</h2>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <Badge tone="outline">{s.kind}</Badge>
          {s.status === 'error' ? <Badge tone="critical"><CircleX /> Error</Badge> : <Badge tone="good">OK</Badge>}
        </div>
      </div>
      <div className="flex flex-col gap-5 p-4">
        <KeyValue
          items={[
            ['Duration', formatDuration(s.duration_ms)],
            ['Self time', formatDuration(selfTime(node))],
            ['Starts at', `+${formatDuration(s.start - start)}`],
            ['Span ID', <span className="inline-flex items-center gap-1"><Mono>{s.span_id}</Mono><CopyButton value={s.span_id} /></span>],
            ['Parent', s.parent_span_id ? <Mono>{s.parent_span_id}</Mono> : 'root'],
            ['Environment', s.environment],
          ]}
        />
        {s.status_message && (
          <div className="rounded-md bg-critical-soft px-3 py-2 text-[13px] text-critical-text">
            <p className="font-medium">{s.status_message}</p>
            {errors.map((e) => (
              <Link key={e.event_id} to={p(`errors/${e.issue_id}`)} className="mt-1 inline-block text-xs font-medium underline">
                Open this error
              </Link>
            ))}
          </div>
        )}
        <div>
          <h3 className="mb-2 text-[13px] font-semibold">Attributes</h3>
          {Object.keys(s.attributes).length ? (
            <KeyValue items={Object.entries(s.attributes).map(([k, v]) => [<Mono>{k}</Mono>, <Mono className="text-fg">{String(v)}</Mono>])} />
          ) : (
            <p className="text-[13px] text-fg-muted">None</p>
          )}
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[13px] font-semibold">Logs from this span</h3>
            <Link to={p(`logs?trace_id=${trace.trace_id}&span_id=${s.span_id}&range=7d`)} className="text-xs text-primary hover:underline">
              Open in Logs
            </Link>
          </div>
          {logs.isPending ? (
            <Skeleton className="h-16 w-full" />
          ) : logs.data?.items.length ? (
            <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
              {logs.data.items.map((l) => (
                <li key={l.id} className="flex items-start gap-2 px-2.5 py-1.5">
                  <SeverityBadge severity={l.severity} className="mt-px" />
                  <div className="min-w-0">
                    <p className="font-mono text-[12px] break-words">{l.message}</p>
                    <p className="text-[11px] text-fg-muted">{formatTimestampPrecise(l.timestamp)}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-fg-muted">No logs were written in this span.</p>
          )}
        </div>
      </div>
    </div>
  )
}
