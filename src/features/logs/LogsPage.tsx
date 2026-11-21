import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Pause, Play, ScrollText, Waypoints, X } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useProject } from '@/app/providers/WorkspaceContext'
import { cssVar, SEVERITY_COLOR_VAR } from '@/components/charts/theme'
import { TimeSeriesChart } from '@/components/charts/TimeSeriesChart'
import { JsonView } from '@/components/data/JsonView'
import { MultiSelect } from '@/components/filters/MultiSelect'
import { SearchInput } from '@/components/filters/SearchInput'
import { TimeRangePicker } from '@/components/filters/TimeRangePicker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardBody } from '@/components/ui/card'
import { Sheet } from '@/components/ui/dialog'
import { SeverityBadge } from '@/components/ui/domain'
import { Callout, CopyButton, EmptyState, KeyValue, Mono, PageHeader, Skeleton } from '@/components/ui/misc'
import { Spinner } from '@/components/ui/spinner'
import { telemetryApi } from '@/features/telemetry/api'
import { useTimeRange } from '@/hooks/useTimeRange'
import { useUrlList, useUrlString } from '@/hooks/useUrlState'
import { formatCompact, formatNumber, formatTimestampPrecise } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import { cn } from '@/lib/utils'
import type { LogEntry } from '@/types/api'

const SEVERITIES = ['debug', 'info', 'warn', 'error', 'fatal'] as const

export default function LogsPage() {
  const { project, services, p } = useProject()
  const [range, setRange] = useTimeRange()
  const [sev, setSev] = useUrlList('severity')
  const [svc, setSvc] = useUrlList('service_id')
  const [envs, setEnvs] = useUrlList('environment')
  const [q, setQ] = useUrlString('q')
  const [traceId, setTraceId] = useUrlString('trace_id')
  const [spanId, setSpanId] = useUrlString('span_id')
  const [live, setLive] = useState(false)
  const [selected, setSelected] = useState<LogEntry | null>(null)
  const relative = range.preset !== 'custom'
  const filters = { org_id: project.organization_id, project_id: project.id, from: range.from, to: relative && live ? Date.now() : range.to, severity: sev, service_id: svc, environment: envs, q, trace_id: traceId, span_id: spanId }
  const key = [project.id, range.from, range.to, sev, svc, envs, q, traceId, spanId]
  const histogram = useQuery({
    queryKey: ['log-histogram', ...key],
    queryFn: () => telemetryApi.logHistogram(filters),
    placeholderData: keepPreviousData,
    refetchInterval: live ? 10_000 : false,
  })
  const logs = useInfiniteQuery({
    queryKey: ['logs', ...key],
    queryFn: ({ pageParam }) => telemetryApi.logs({ ...filters, cursor: pageParam, limit: 100 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: live ? 5_000 : false,
  })
  const rows = useMemo(() => logs.data?.pages.flatMap((pg) => pg.items) ?? [], [logs.data])
  const total = logs.data?.pages[0]?.total ?? -1
  const sevColor = useCallback((name: string) => cssVar(SEVERITY_COLOR_VAR[name] ?? '--axis'), [])

  return (
    <>
      <PageHeader
        title="Logs"
        description="Structured logs from every service, filtered and paged on the server."
        actions={
          <>
            {relative && (
              <Button onClick={() => setLive((x) => !x)} aria-pressed={live} variant={live ? 'primary' : 'secondary'}>
                {live ? <Pause /> : <Play />} {live ? 'Live' : 'Live tail'}
              </Button>
            )}
            <TimeRangePicker />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={q} onChange={setQ} placeholder="Search messages and attributes" className="max-w-lg" />
          <MultiSelect label="Severity" options={SEVERITIES.map((s) => ({ value: s, label: s.toUpperCase() }))} value={sev} onChange={setSev} />
          <MultiSelect label="Service" options={services.map((s) => ({ value: s.id, label: s.name }))} value={svc} onChange={setSvc} />
          <MultiSelect label="Environment" options={[...new Set(services.flatMap((s) => s.environments.map((e) => e.name)))].map((e) => ({ value: e, label: e }))} value={envs} onChange={setEnvs} />
          {traceId && (
            <Badge tone="info" className="h-8 gap-1.5 px-2 text-[13px]">
              <Waypoints /> trace <Mono>{traceId.slice(0, 12)}…</Mono>
              <button className="cursor-pointer" onClick={() => { setTraceId(''); setSpanId('') }} aria-label="Clear trace filter">
                <X />
              </button>
            </Badge>
          )}
          {spanId && (
            <Badge tone="info" className="h-8 gap-1.5 px-2 text-[13px]">
              span <Mono>{spanId}</Mono>
              <button className="cursor-pointer" onClick={() => setSpanId('')} aria-label="Clear span filter">
                <X />
              </button>
            </Badge>
          )}
        </div>
      </PageHeader>

      <Card className="mb-4">
        <CardBody className="pt-4">
          {histogram.data ? (
            <TimeSeriesChart
              series={histogram.data.series}
              kind="stacked"
              height={140}
              color={sevColor}
              format={formatCompact}
              ariaLabel="Log volume by severity over time"
              bucketMs={histogram.data.bucket_ms}
              onBucketClick={(f, t) => setRange('custom', f, t)}
            />
          ) : (
            <Skeleton className="h-[140px] w-full" />
          )}
          {traceId && <p className="mt-2 text-xs text-fg-muted">The chart ignores the trace filter; the list below applies it.</p>}
        </CardBody>
      </Card>

      {logs.isError && <Callout tone="critical" className="mb-4">{errorMessage(logs.error)}</Callout>}
      <Card>
        <div className="flex items-center justify-between border-b border-border px-4 py-2 text-xs text-fg-muted">
          <span>{total >= 0 ? `${formatNumber(total)} log lines match` : `${formatNumber(rows.length)} shown`}</span>
          {logs.isFetching && <Spinner className="size-3.5" />}
        </div>
        {logs.isPending ? (
          <div className="p-4"><Skeleton className="h-64 w-full" /></div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<ScrollText />} title="No logs match">
            {logs.hasNextPage ? 'Nothing found in the most recent part of the range yet.' : 'Try a longer time range or fewer filters.'}
            {logs.hasNextPage && <Button className="mt-3" onClick={() => logs.fetchNextPage()}>Search further back</Button>}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="sr-only">
                <tr><th>Time</th><th>Severity</th><th>Service</th><th>Message</th></tr>
              </thead>
              <tbody className="font-mono text-[12.5px]">
                {rows.map((l) => (
                  <tr
                    key={l.id}
                    tabIndex={0}
                    onClick={() => setSelected(l)}
                    onKeyDown={(e) => e.key === 'Enter' && setSelected(l)}
                    className={cn('cursor-pointer border-b border-border last:border-0 hover:bg-surface-2 focus-visible:bg-surface-2', selected?.id === l.id && 'bg-surface-2', (l.severity === 'error' || l.severity === 'fatal') && 'bg-critical-soft/40')}
                  >
                    <td className="py-1.5 pr-3 pl-4 whitespace-nowrap text-fg-muted">{formatTimestampPrecise(l.timestamp)}</td>
                    <td className="py-1.5 pr-3"><SeverityBadge severity={l.severity} /></td>
                    <td className="py-1.5 pr-3 whitespace-nowrap text-fg-secondary">{l.service}</td>
                    <td className="w-full max-w-0 py-1.5 pr-4">
                      <span className="block truncate">{l.message}</span>
                    </td>
                    <td className="py-1.5 pr-4">{l.trace_id && <Waypoints className="size-3.5 text-fg-muted" aria-label="Has trace" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-center border-t border-border p-3">
              {logs.hasNextPage ? (
                <Button onClick={() => logs.fetchNextPage()} loading={logs.isFetchingNextPage}>Load older logs</Button>
              ) : (
                <span className="text-xs text-fg-muted">End of results for this time range</span>
              )}
            </div>
          </div>
        )}
      </Card>

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)} title="Log entry" description={selected ? `${formatTimestampPrecise(selected.timestamp)} · ${selected.service}` : undefined}>
        {selected && (
          <div className="flex flex-col gap-5 p-5">
            <div className="flex items-start gap-2">
              <SeverityBadge severity={selected.severity} />
              <p className="font-mono text-[13px] break-words">{selected.message}</p>
            </div>
            <KeyValue
              items={[
                ['Service', selected.service],
                ['Environment', selected.environment],
                ['Timestamp', <Mono>{selected.timestamp}</Mono>],
                ['Trace ID', selected.trace_id ? <span className="inline-flex items-center gap-1"><Mono>{selected.trace_id}</Mono><CopyButton value={selected.trace_id} /></span> : '—'],
                ['Span ID', selected.span_id ? <Mono>{selected.span_id}</Mono> : '—'],
              ]}
            />
            {selected.trace_id && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" asChild>
                  <Link to={p(`traces/${selected.trace_id}${selected.span_id ? `?span=${selected.span_id}` : ''}`)}><Waypoints /> Open trace</Link>
                </Button>
                <Button size="sm" onClick={() => { setTraceId(selected.trace_id!); setSpanId(''); setSelected(null) }}>
                  <ScrollText /> All logs in this trace
                </Button>
              </div>
            )}
            <div>
              <h3 className="mb-2 text-[13px] font-semibold">JSON payload</h3>
              <JsonView value={selected} />
            </div>
          </div>
        )}
      </Sheet>
    </>
  )
}
