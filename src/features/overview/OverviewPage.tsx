import { useQuery } from '@tanstack/react-query'
import { Bell, Bug, ChevronRight, RefreshCw } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { useProject } from '@/app/providers/WorkspaceContext'
import { StatTile } from '@/components/charts/StatTile'
import { TimeSeriesChart } from '@/components/charts/TimeSeriesChart'
import { MultiSelect } from '@/components/filters/MultiSelect'
import { TimeRangePicker } from '@/components/filters/TimeRangePicker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { HealthBadge, LanguageTag } from '@/components/ui/domain'
import { Callout, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc'
import { DataTable, columnHelper } from '@/components/tables/DataTable'
import { telemetryApi } from '@/features/telemetry/api'
import { useServiceColor } from '@/hooks/useServiceColor'
import { useTimeRange } from '@/hooks/useTimeRange'
import { useUrlList } from '@/hooks/useUrlState'
import { formatCompact, formatDuration, formatNumber, formatPercent, timeAgo } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import type { ServiceHealth } from '@/types/api'

const h = columnHelper<ServiceHealth>()

export default function OverviewPage() {
  const { project, services, p } = useProject()
  const [range, setRange] = useTimeRange()
  const [envs, setEnvs] = useUrlList('environment')
  const navigate = useNavigate()
  const color = useServiceColor()
  const q = useQuery({
    queryKey: ['overview', project.id, range.from, range.to, envs],
    queryFn: () => telemetryApi.overview({ org_id: project.organization_id, project_id: project.id, from: range.from, to: range.to, environment: envs }),
    refetchInterval: range.preset === '15m' || range.preset === '1h' ? 30_000 : false,
  })
  const envOptions = useMemo(() => [...new Set(services.flatMap((s) => s.environments.map((e) => e.name)))].map((e) => ({ value: e, label: e })), [services])
  const d = q.data
  const columns = useMemo(
    () => [
      h.accessor('service', { header: 'Service', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
      h.accessor('language', { header: 'Language', cell: (c) => <LanguageTag language={c.getValue()} /> }),
      h.accessor('status', { header: 'Health', cell: (c) => <HealthBadge status={c.getValue()} /> }),
      h.accessor('request_count', { header: 'Requests', cell: (c) => <span className="tabular">{formatNumber(c.getValue())}</span>, meta: { className: 'text-right' } }),
      h.accessor('error_rate', { header: 'Error rate', cell: (c) => <span className="tabular">{formatPercent(c.getValue())}</span>, meta: { className: 'text-right' } }),
      h.accessor('p95_ms', { header: 'p95 latency', cell: (c) => <span className="tabular">{c.getValue() ? formatDuration(c.getValue()) : '—'}</span>, meta: { className: 'text-right' } }),
      h.accessor('last_seen_at', { header: 'Last seen', enableSorting: false, cell: (c) => <span className="text-fg-muted">{timeAgo(c.getValue())}</span> }),
    ],
    [],
  )

  if (!services.length) {
    return (
      <>
        <PageHeader title="Overview" description={project.name} />
        <Card>
          <EmptyState title="No services in this project yet" action={<Button variant="primary" asChild><Link to={p('services?new=1')}>Add a service</Link></Button>}>
            Add a service, create an ingestion key and install the SDK to start seeing errors, logs and traces here.
          </EmptyState>
        </Card>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title="Overview"
        description={`${project.name} · ${services.length} service${services.length === 1 ? '' : 's'}`}
        actions={
          <>
            <MultiSelect label="Environment" options={envOptions} value={envs} onChange={setEnvs} />
            <TimeRangePicker />
            <Button size="icon" onClick={() => q.refetch()} aria-label="Refresh" disabled={q.isFetching}>
              <RefreshCw className={q.isFetching ? 'animate-spin' : ''} />
            </Button>
          </>
        }
      />
      {q.isError && <Callout tone="critical" className="mb-4" title="Could not load the overview">{errorMessage(q.error)}</Callout>}
      {d && !d.totals.requests && !d.totals.logs && !d.totals.errors && (
        <Callout tone="info" className="mb-4" title="No telemetry in this time range">
          Try a longer time range, or check that your services are sending data on the <Link className="underline" to={p('services')}>Services</Link> page.
        </Callout>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Total errors" value={d ? formatCompact(d.totals.errors) : ''} current={d?.totals.errors} previous={d?.previous.errors} higherIsBad loading={q.isPending} />
        <StatTile label="Error rate" value={d ? formatPercent(d.totals.error_rate) : ''} current={d?.totals.error_rate} previous={d?.previous.error_rate} higherIsBad loading={q.isPending} hint="Share of traces with an error" />
        <StatTile label="Log events" value={d ? formatCompact(d.totals.logs) : ''} current={d?.totals.logs} previous={d?.previous.logs} loading={q.isPending} />
        <StatTile label="Requests" value={d ? formatCompact(d.totals.requests) : ''} current={d?.totals.requests} previous={d?.previous.requests} loading={q.isPending} hint="Server and client spans across all services" />
        <StatTile label="Avg response time" value={d ? formatDuration(d.totals.avg_response_ms) : ''} current={d?.totals.avg_response_ms} previous={d?.previous.avg_response_ms} higherIsBad loading={q.isPending} />
        <StatTile label="Traces" value={d ? formatCompact(d.totals.traces) : ''} current={d?.totals.traces} previous={d?.previous.traces} loading={q.isPending} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Request volume by service" description="Requests per interval" />
          <CardBody>
            {d ? (
              <TimeSeriesChart
                series={d.requests_series}
                kind="line"
                color={color}
                format={formatCompact}
                ariaLabel="Request volume by service over time"
                bucketMs={d.bucket_ms}
                onBucketClick={(f, t) => setRange('custom', f, t)}
              />
            ) : (
              <Skeleton className="h-[220px] w-full" />
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Errors" description="Error events per interval" actions={<Button size="sm" variant="ghost" asChild><Link to={p('errors')}>View errors <ChevronRight /></Link></Button>} />
          <CardBody>
            {d ? (
              <TimeSeriesChart series={d.errors_series} kind="bar" format={formatCompact} ariaLabel="Error events over time" bucketMs={d.bucket_ms} onBucketClick={(f, t) => navigate(p(`errors?range=custom&from=${f}&to=${t}`))} />
            ) : (
              <Skeleton className="h-[220px] w-full" />
            )}
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Service health" description="Healthy: error rate ≤ 2% and p95 ≤ 1.5 s. Degraded: above either. Critical: error rate above 5%." />
        <DataTable columns={columns} data={d?.service_health ?? []} loading={q.isPending} rowId={(r) => r.service_id} onRowClick={(r) => navigate(p(`services/${r.service_id}`))} />
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Recent critical errors" description="Unresolved crashes and high-volume errors" actions={<Button size="sm" variant="ghost" asChild><Link to={p('errors')}>All errors <ChevronRight /></Link></Button>} />
          {q.isPending ? (
            <CardBody><Skeleton className="h-32 w-full" /></CardBody>
          ) : d?.recent_critical_errors.length ? (
            <ul className="divide-y divide-border">
              {d.recent_critical_errors.map((i) => (
                <li key={i.id}>
                  <Link to={p(`errors/${i.id}`)} className="flex items-start gap-3 px-4 py-2.5 hover:bg-surface-2">
                    <Bug className="mt-0.5 size-4 shrink-0 text-critical-text" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium">
                        {i.error_type}: <span className="font-normal text-fg-secondary">{i.message}</span>
                      </p>
                      <p className="mt-0.5 truncate text-xs text-fg-muted">
                        {i.services.map((s) => s.name).join(', ')} · {formatNumber(i.count)} events · last {timeAgo(i.last_seen)}
                      </p>
                    </div>
                    {i.unhandled && <Badge tone="critical">Unhandled</Badge>}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No critical errors" className="py-8">Nothing unresolved and severe in this time range.</EmptyState>
          )}
        </Card>
        <Card>
          <CardHeader title="Recent alerts" actions={<Button size="sm" variant="ghost" asChild><Link to={p('alerts')}>Alerts <ChevronRight /></Link></Button>} />
          {q.isPending ? (
            <CardBody><Skeleton className="h-32 w-full" /></CardBody>
          ) : d?.recent_alerts.length ? (
            <ul className="divide-y divide-border">
              {d.recent_alerts.map((a) => (
                <li key={a.id} className="flex items-start gap-3 px-4 py-2.5">
                  <Bell className="mt-0.5 size-4 shrink-0 text-fg-muted" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{a.rule_name}</p>
                    <p className="mt-0.5 text-xs text-fg-muted">
                      {a.value} · {timeAgo(a.triggered_at)}
                    </p>
                  </div>
                  {a.state === 'firing' ? <Badge tone="critical">Firing</Badge> : <Badge tone="good">Resolved</Badge>}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No recent alerts" className="py-8" />
          )}
        </Card>
      </div>
    </>
  )
}
