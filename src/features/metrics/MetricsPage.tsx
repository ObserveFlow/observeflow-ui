import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useProject } from '@/app/providers/WorkspaceContext'
import { TimeSeriesChart } from '@/components/charts/TimeSeriesChart'
import { MultiSelect } from '@/components/filters/MultiSelect'
import { TimeRangePicker } from '@/components/filters/TimeRangePicker'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Callout, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc'
import { telemetryApi } from '@/features/telemetry/api'
import { useServiceColor } from '@/hooks/useServiceColor'
import { useTimeRange } from '@/hooks/useTimeRange'
import { useUrlList } from '@/hooks/useUrlState'
import { formatCompact, formatDuration } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import type { Series } from '@/types/api'

function ChartCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody>{children}</CardBody>
    </Card>
  )
}

const hasData = (s: Series[] | undefined) => !!s?.some((x) => x.points.some((p) => p[1] > 0))

export default function MetricsPage() {
  const { project, services } = useProject()
  const [range, setRange] = useTimeRange()
  const [svc, setSvc] = useUrlList('service_id')
  const [envs, setEnvs] = useUrlList('environment')
  const color = useServiceColor()
  const q = useQuery({
    queryKey: ['metrics', project.id, range.from, range.to, svc, envs],
    queryFn: () => telemetryApi.metrics({ org_id: project.organization_id, project_id: project.id, from: range.from, to: range.to, service_id: svc, environment: envs }),
    placeholderData: keepPreviousData,
  })
  const d = q.data
  const single = svc.length === 1 ? services.find((s) => s.id === svc[0]) : null
  const zoom = (f: number, t: number) => setRange('custom', f, t)
  const pct = useMemo(() => (v: number) => `${v.toFixed(v < 10 ? 1 : 0)}%`, [])
  const loading = <Skeleton className="h-[220px] w-full" />

  return (
    <>
      <PageHeader
        title="Metrics"
        description="Request rates, errors and latency derived from traces, plus runtime and custom metrics. Click a chart to zoom into that interval."
        actions={
          <>
            <MultiSelect label="Service" options={services.map((s) => ({ value: s.id, label: s.name }))} value={svc} onChange={setSvc} />
            <MultiSelect label="Environment" options={[...new Set(services.flatMap((s) => s.environments.map((e) => e.name)))].map((e) => ({ value: e, label: e }))} value={envs} onChange={setEnvs} />
            <TimeRangePicker />
          </>
        }
      />
      {q.isError && <Callout tone="critical" className="mb-4">{errorMessage(q.error)}</Callout>}
      {d && !hasData(d.request_rate) && !hasData(d.cpu) ? (
        <Card>
          <EmptyState title="No metrics in this time range">Metrics appear once services send traces or runtime metrics.</EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <ChartCard title="Request rate" description="Requests per minute, by service">
            {d ? <TimeSeriesChart series={d.request_rate} color={color} format={formatCompact} ariaLabel="Request rate by service" bucketMs={d.bucket_ms} onBucketClick={zoom} /> : loading}
          </ChartCard>
          <ChartCard title="Error rate" description="Share of requests that failed, by service">
            {d ? <TimeSeriesChart series={d.error_rate} color={color} format={pct} ariaLabel="Error rate by service" bucketMs={d.bucket_ms} onBucketClick={zoom} /> : loading}
          </ChartCard>
          <ChartCard title={single ? `Latency percentiles: ${single.name}` : 'p95 latency'} description={single ? 'p50, p95 and p99 per interval' : 'Select one service to see p50/p95/p99'}>
            {d ? <TimeSeriesChart series={d.latency} color={single ? undefined : color} format={formatDuration} ariaLabel="Latency" bucketMs={d.bucket_ms} onBucketClick={zoom} /> : loading}
          </ChartCard>
          <ChartCard title="CPU usage" description="Percent of one core, server-side services">
            {d ? hasData(d.cpu) ? <TimeSeriesChart series={d.cpu} color={color} format={pct} ariaLabel="CPU usage by service" /> : <EmptyState title="No CPU metrics" className="py-10">Browser services don't report CPU.</EmptyState> : loading}
          </ChartCard>
          <ChartCard title="Memory" description="Resident memory (MB), server-side services">
            {d ? hasData(d.memory) ? <TimeSeriesChart series={d.memory} color={color} format={(v) => `${Math.round(v)} MB`} ariaLabel="Memory by service" /> : <EmptyState title="No memory metrics" className="py-10" /> : loading}
          </ChartCard>
          {d?.custom.map((m) => (
            <ChartCard key={m.name} title={m.name} description={`Custom metric · ${m.unit} per interval`}>
              <TimeSeriesChart series={m.series} kind="bar" format={formatCompact} ariaLabel={m.name} bucketMs={d.bucket_ms} onBucketClick={zoom} />
            </ChartCard>
          ))}
        </div>
      )}
    </>
  )
}
