import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Bug } from 'lucide-react'
import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { useProject } from '@/app/providers/WorkspaceContext'
import { Sparkline } from '@/components/charts/Sparkline'
import { MultiSelect } from '@/components/filters/MultiSelect'
import { SearchInput } from '@/components/filters/SearchInput'
import { TimeRangePicker } from '@/components/filters/TimeRangePicker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { IssueStatusBadge } from '@/components/ui/domain'
import { NativeSelect } from '@/components/ui/input'
import { Avatar, Callout, EmptyState, PageHeader } from '@/components/ui/misc'
import { DataTable, columnHelper } from '@/components/tables/DataTable'
import { telemetryApi } from '@/features/telemetry/api'
import { useTimeRange } from '@/hooks/useTimeRange'
import { useUrlList, useUrlString } from '@/hooks/useUrlState'
import { formatNumber, timeAgo } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import type { Issue } from '@/types/api'

const h = columnHelper<Issue>()
const PAGE = 25

export default function ErrorsPage() {
  const { project, services, p } = useProject()
  const [range] = useTimeRange()
  const [status, setStatus] = useUrlList('status')
  const [svc, setSvc] = useUrlList('service_id')
  const [envs, setEnvs] = useUrlList('environment')
  const [q, setQ] = useUrlString('q')
  const [sort, setSort] = useUrlString('sort', 'last_seen')
  const [page, setPage] = useUrlString('page', '0')
  const navigate = useNavigate()
  const effectiveStatus = status.length ? status : ['unresolved']
  const query = useQuery({
    queryKey: ['issues', project.id, range.from, range.to, effectiveStatus, svc, envs, q, sort, page],
    queryFn: () =>
      telemetryApi.issues({ org_id: project.organization_id, project_id: project.id, from: range.from, to: range.to, status: effectiveStatus, service_id: svc, environment: envs, q, sort, cursor: Number(page) * PAGE, limit: PAGE }),
    placeholderData: keepPreviousData,
  })
  const columns = useMemo(
    () => [
      h.accessor('error_type', {
        header: 'Error',
        enableSorting: false,
        cell: (c) => {
          const i = c.row.original
          return (
            <div className="max-w-xl min-w-64">
              <p className="truncate">
                <span className="font-semibold">{i.error_type}</span>
                <span className="text-fg-secondary"> {i.message}</span>
              </p>
              <p className="mt-0.5 flex items-center gap-2 truncate text-xs text-fg-muted">
                <span className="truncate font-mono">{i.culprit}</span>
                {i.unhandled && <Badge tone="critical">Unhandled</Badge>}
                {Date.now() - Date.parse(i.first_seen) < 86_400_000 && <Badge tone="info">New</Badge>}
              </p>
            </div>
          )
        },
      }),
      h.accessor('trend', { header: 'Trend', enableSorting: false, cell: (c) => <Sparkline values={c.getValue()} label={`Occurrences over the time range: ${c.getValue().join(', ')}`} /> }),
      h.accessor('count', { header: 'Events', enableSorting: false, cell: (c) => <span className="font-medium tabular">{formatNumber(c.getValue())}</span>, meta: { className: 'text-right' } }),
      h.accessor('services', { header: 'Services', enableSorting: false, cell: (c) => <span className="whitespace-nowrap text-fg-secondary">{c.getValue().map((s) => s.name).join(', ')}</span> }),
      h.accessor('environments', { header: 'Environments', enableSorting: false, cell: (c) => <div className="flex gap-1">{c.getValue().map((e) => <Badge key={e} tone="outline">{e}</Badge>)}</div> }),
      h.accessor('first_seen', { header: 'First seen', enableSorting: false, cell: (c) => <span className="whitespace-nowrap text-fg-muted">{timeAgo(c.getValue())}</span> }),
      h.accessor('last_seen', { header: 'Last seen', enableSorting: false, cell: (c) => <span className="whitespace-nowrap text-fg-muted">{timeAgo(c.getValue())}</span> }),
      h.accessor('assignee', { header: 'Assignee', enableSorting: false, cell: (c) => (c.getValue() ? <span title={c.getValue()!.name}><Avatar name={c.getValue()!.name} className="size-6" /></span> : <span className="text-fg-muted">—</span>) }),
      h.accessor('status', { header: 'Status', enableSorting: false, cell: (c) => <IssueStatusBadge status={c.getValue()} /> }),
    ],
    [],
  )
  const data = query.data
  const pageNum = Number(page)
  return (
    <>
      <PageHeader title="Errors" description="Errors grouped by type and stack trace. Each group collects every occurrence." actions={<TimeRangePicker />}>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={q} onChange={(v) => { setQ(v); setPage('0') }} placeholder="Search error type, message or function" className="max-w-md" />
          <MultiSelect label="Status" options={[{ value: 'unresolved', label: 'Unresolved' }, { value: 'resolved', label: 'Resolved' }, { value: 'ignored', label: 'Ignored' }]} value={effectiveStatus} onChange={(v) => { setStatus(v); setPage('0') }} />
          <MultiSelect label="Service" options={services.map((s) => ({ value: s.id, label: s.name }))} value={svc} onChange={(v) => { setSvc(v); setPage('0') }} />
          <MultiSelect label="Environment" options={[...new Set(services.flatMap((s) => s.environments.map((e) => e.name)))].map((e) => ({ value: e, label: e }))} value={envs} onChange={setEnvs} />
          <NativeSelect value={sort} onChange={(e) => setSort(e.target.value)} className="w-auto" aria-label="Sort by">
            <option value="last_seen">Sort: last seen</option>
            <option value="first_seen">Sort: first seen</option>
            <option value="count">Sort: most events</option>
          </NativeSelect>
        </div>
      </PageHeader>
      {query.isError && <Callout tone="critical" className="mb-4">{errorMessage(query.error)}</Callout>}
      <Card>
        <DataTable
          columns={columns}
          data={data?.items ?? []}
          loading={query.isPending}
          rowId={(r) => r.id}
          onRowClick={(r) => navigate(p(`errors/${r.id}?range=${range.preset}${range.preset === 'custom' ? `&from=${range.from}&to=${range.to}` : ''}`))}
          empty={
            <EmptyState icon={<Bug />} title={q || svc.length || envs.length ? 'No errors match these filters' : 'No errors in this time range'}>
              {effectiveStatus.includes('unresolved') && effectiveStatus.length === 1 ? 'Nothing unresolved. Change the status filter to see resolved or ignored errors.' : 'Try a longer time range.'}
            </EmptyState>
          }
        />
        {data && data.total > PAGE && (
          <div className="flex items-center justify-between border-t border-border px-4 py-2 text-[13px] text-fg-muted">
            <span>
              {pageNum * PAGE + 1}–{Math.min(data.total, (pageNum + 1) * PAGE)} of {data.total} error groups
            </span>
            <div className="flex gap-2">
              <Button size="sm" disabled={pageNum === 0} onClick={() => setPage(String(pageNum - 1))}>Previous</Button>
              <Button size="sm" disabled={!data.next_cursor} onClick={() => setPage(String(pageNum + 1))}>Next</Button>
            </div>
          </div>
        )}
      </Card>
    </>
  )
}
