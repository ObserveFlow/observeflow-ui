import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { CircleX, Waypoints } from 'lucide-react'
import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { useProject } from '@/app/providers/WorkspaceContext'
import { EChart } from '@/components/charts/EChart'
import { chartTokens, cssVar, useThemeVersion } from '@/components/charts/theme'
import { MultiSelect } from '@/components/filters/MultiSelect'
import { SearchInput } from '@/components/filters/SearchInput'
import { TimeRangePicker } from '@/components/filters/TimeRangePicker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { NativeSelect } from '@/components/ui/input'
import { Callout, EmptyState, Mono, PageHeader, Skeleton } from '@/components/ui/misc'
import { DataTable, columnHelper } from '@/components/tables/DataTable'
import { telemetryApi } from '@/features/telemetry/api'
import { useTimeRange } from '@/hooks/useTimeRange'
import { useUrlList, useUrlString } from '@/hooks/useUrlState'
import { formatDateTime, formatDuration } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import type { TraceSummary } from '@/types/api'

const h = columnHelper<TraceSummary>()

export default function TracesPage() {
  const { project, services, p } = useProject()
  const [range] = useTimeRange()
  const [svc, setSvc] = useUrlList('service_id')
  const [envs, setEnvs] = useUrlList('environment')
  const [status, setStatus] = useUrlString('status')
  const [minDur, setMinDur] = useUrlString('min_duration')
  const [q, setQ] = useUrlString('q')
  const navigate = useNavigate()
  const theme = useThemeVersion()
  const traces = useInfiniteQuery({
    queryKey: ['traces', project.id, range.from, range.to, svc, envs, status, minDur, q],
    queryFn: ({ pageParam }) => telemetryApi.traces({ org_id: project.organization_id, project_id: project.id, from: range.from, to: range.to, service_id: svc, environment: envs, status, min_duration: minDur, q, cursor: pageParam, limit: 50 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  })
  const rows = useMemo(() => traces.data?.pages.flatMap((pg) => pg.items) ?? [], [traces.data])
  const maxDur = Math.max(1, ...rows.map((r) => r.duration_ms))

  const scatter = useMemo(() => {
    const t = chartTokens()
    const ok = rows.filter((r) => !r.error_count).map((r) => [Date.parse(r.start), r.duration_ms, r.trace_id])
    const bad = rows.filter((r) => r.error_count).map((r) => [Date.parse(r.start), r.duration_ms, r.trace_id])
    return {
      animation: false,
      grid: { left: 8, right: 12, top: 34, bottom: 4, containLabel: true },
      legend: { top: 0, left: 0, itemWidth: 10, itemHeight: 10, textStyle: { color: t.secondary, fontSize: 12 } },
      tooltip: {
        trigger: 'item',
        backgroundColor: t.surface,
        borderColor: t.border,
        textStyle: { color: t.text, fontSize: 12 },
        formatter: (pt: { data: [number, number, string]; seriesName: string }) => `${pt.seriesName}<br/>${formatDateTime(pt.data[0])}<br/><b>${formatDuration(pt.data[1])}</b><br/><span style="font-family:monospace">${pt.data[2].slice(0, 16)}…</span>`,
      },
      xAxis: { type: 'time', axisLine: { lineStyle: { color: t.grid } }, axisLabel: { color: t.muted, fontSize: 11, hideOverlap: true }, splitLine: { show: false } },
      yAxis: { type: 'log', name: 'duration', nameTextStyle: { color: t.muted, fontSize: 11 }, axisLabel: { color: t.muted, fontSize: 11, formatter: (v: number) => formatDuration(v) }, splitLine: { lineStyle: { color: t.grid } } },
      series: [
        { name: 'OK', type: 'scatter', data: ok, symbolSize: 8, itemStyle: { color: cssVar('--series-1'), opacity: 0.75, borderColor: t.surface, borderWidth: 1 } },
        { name: 'Error', type: 'scatter', data: bad, symbol: 'diamond', symbolSize: 10, itemStyle: { color: t.critical, borderColor: t.surface, borderWidth: 1 } },
      ],
    }
  }, [rows, theme])

  const columns = useMemo(
    () => [
      h.accessor('start', { header: 'Started', enableSorting: false, cell: (c) => <span className="whitespace-nowrap text-fg-muted tabular">{formatDateTime(c.getValue())}</span> }),
      h.accessor('root_name', {
        header: 'Root operation',
        enableSorting: false,
        cell: (c) => (
          <div className="min-w-48">
            <p className="font-medium">{c.getValue()}</p>
            <p className="text-xs text-fg-muted">
              {c.row.original.root_service} · <Mono>{c.row.original.trace_id.slice(0, 12)}…</Mono>
            </p>
          </div>
        ),
      }),
      h.accessor('duration_ms', {
        header: 'Duration',
        enableSorting: false,
        cell: (c) => (
          <div className="flex min-w-36 items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full" style={{ width: `${Math.max(2, (c.getValue() / maxDur) * 100)}%`, background: c.row.original.error_count ? 'var(--critical)' : 'var(--series-1)' }} />
            </div>
            <span className="w-16 text-right tabular">{formatDuration(c.getValue())}</span>
          </div>
        ),
      }),
      h.accessor('span_count', { header: 'Spans', enableSorting: false, cell: (c) => <span className="tabular">{c.getValue()}</span>, meta: { className: 'text-right' } }),
      h.accessor('services', { header: 'Services', enableSorting: false, cell: (c) => <div className="flex flex-wrap gap-1">{c.getValue().map((s) => <Badge key={s} tone="outline">{s}</Badge>)}</div> }),
      h.accessor('error_count', { header: 'Status', enableSorting: false, cell: (c) => (c.getValue() ? <Badge tone="critical"><CircleX /> Error</Badge> : <Badge tone="good">OK</Badge>) }),
    ],
    [maxDur],
  )

  return (
    <>
      <PageHeader title="Traces" description="Requests followed across services, end to end." actions={<TimeRangePicker />}>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={q} onChange={setQ} placeholder="Operation name or trace ID" className="max-w-md" />
          <MultiSelect label="Service" options={services.map((s) => ({ value: s.id, label: s.name }))} value={svc} onChange={setSvc} />
          <MultiSelect label="Environment" options={[...new Set(services.flatMap((s) => s.environments.map((e) => e.name)))].map((e) => ({ value: e, label: e }))} value={envs} onChange={setEnvs} />
          <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto" aria-label="Status">
            <option value="">Status: all</option>
            <option value="error">Status: error</option>
            <option value="ok">Status: OK</option>
          </NativeSelect>
          <NativeSelect value={minDur} onChange={(e) => setMinDur(e.target.value)} className="w-auto" aria-label="Minimum duration">
            <option value="">Any duration</option>
            <option value="100">≥ 100 ms</option>
            <option value="500">≥ 500 ms</option>
            <option value="1000">≥ 1 s</option>
            <option value="3000">≥ 3 s</option>
          </NativeSelect>
        </div>
      </PageHeader>
      {traces.isError && <Callout tone="critical" className="mb-4">{errorMessage(traces.error)}</Callout>}
      <Card className="mb-4">
        <CardHeader title="Duration of loaded traces" description="Each dot is a trace. Click one to open it. The y-axis is logarithmic." />
        <CardBody>
          {traces.isPending ? (
            <Skeleton className="h-[200px] w-full" />
          ) : (
            <EChart option={scatter} height={200} ariaLabel="Trace durations over time" onClick={(pt) => navigate(p(`traces/${(pt.data as [number, number, string])[2]}`))} />
          )}
        </CardBody>
      </Card>
      <Card>
        <DataTable
          columns={columns}
          data={rows}
          loading={traces.isPending}
          rowId={(r) => r.trace_id}
          onRowClick={(r) => navigate(p(`traces/${r.trace_id}`))}
          empty={<EmptyState icon={<Waypoints />} title="No traces match">Try a longer time range or fewer filters.</EmptyState>}
        />
        {traces.hasNextPage && (
          <div className="flex justify-center border-t border-border p-3">
            <Button onClick={() => traces.fetchNextPage()} loading={traces.isFetchingNextPage}>Load older traces</Button>
          </div>
        )}
      </Card>
    </>
  )
}
