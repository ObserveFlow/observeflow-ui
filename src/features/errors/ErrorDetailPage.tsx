import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronLeft, ChevronRight, CircleCheck, CircleMinus, RotateCcw, ScrollText, UserRound, Waypoints } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useProject } from '@/app/providers/WorkspaceContext'
import { TimeSeriesChart } from '@/components/charts/TimeSeriesChart'
import { TimeRangePicker } from '@/components/filters/TimeRangePicker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { IssueStatusBadge } from '@/components/ui/domain'
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from '@/components/ui/dropdown'
import { Avatar, Callout, CopyButton, EmptyState, KeyValue, Mono, Skeleton } from '@/components/ui/misc'
import { PageSpinner } from '@/components/ui/spinner'
import { useToast } from '@/components/ui/toast'
import { useMembers } from '@/features/organizations/api'
import { telemetryApi } from '@/features/telemetry/api'
import { useTimeRange } from '@/hooks/useTimeRange'
import { formatDateTime, formatNumber, timeAgo } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import type { IssueStatus } from '@/types/api'
import { StackTrace } from './StackTrace'

export default function ErrorDetailPage() {
  const { issueId = '' } = useParams()
  const { project, org, p, can } = useProject()
  const [range] = useTimeRange()
  const qc = useQueryClient()
  const toast = useToast()
  const members = useMembers(org.id)
  const scope = { org_id: project.organization_id, project_id: project.id, from: range.from, to: range.to }
  const issue = useQuery({ queryKey: ['issue', issueId, range.from, range.to], queryFn: () => telemetryApi.issue(issueId, scope), placeholderData: keepPreviousData })
  const events = useInfiniteQuery({
    queryKey: ['issue-events', issueId],
    queryFn: ({ pageParam }) => telemetryApi.issueEvents(issueId, { org_id: project.organization_id, project_id: project.id, cursor: pageParam, limit: 20 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  })
  const [index, setIndex] = useState(0)
  const all = useMemo(() => events.data?.pages.flatMap((pg) => pg.items) ?? [], [events.data])
  const ev = all[index]
  const update = useMutation({
    // The API sets status and assignee together; keep whichever is unchanged.
    mutationFn: (body: { status?: IssueStatus; assignee_id?: string | null }) =>
      telemetryApi.setIssueState({ org_id: project.organization_id, project_id: project.id }, issueId, {
        status: body.status ?? issue.data!.status,
        assignee_id: body.assignee_id !== undefined ? body.assignee_id : (issue.data!.assignee?.id ?? null),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['issue', issueId] })
      qc.invalidateQueries({ queryKey: ['issues', project.id] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const trend = useMemo(() => {
    const t = issue.data?.trend ?? []
    const w = (range.to - range.from) / Math.max(1, t.length)
    return [{ name: 'events', points: t.map((v, i) => [range.from + i * w, v] as [number, number]) }]
  }, [issue.data, range])

  if (issue.isPending) return <PageSpinner />
  if (issue.isError)
    return (
      <EmptyState title="Error not found" action={<Button asChild><Link to={p('errors')}>Back to errors</Link></Button>}>
        {errorMessage(issue.error)}
      </EmptyState>
    )
  const i = issue.data
  const goNext = async () => {
    if (index + 1 >= all.length && events.hasNextPage) await events.fetchNextPage()
    setIndex((x) => x + 1)
  }
  const canWrite = can('member')
  return (
    <>
      <Link to={p('errors')} className="mb-3 inline-flex items-center gap-1 text-[13px] text-fg-muted hover:text-fg">
        <ArrowLeft className="size-3.5" /> Errors
      </Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <IssueStatusBadge status={i.status} />
            {i.unhandled && <Badge tone="critical">Unhandled</Badge>}
            {i.services.map((s) => (
              <Badge key={s.id} tone="outline">{s.name}</Badge>
            ))}
          </div>
          <h1 className="text-xl font-semibold tracking-tight break-words">{i.error_type}</h1>
          <p className="mt-1 text-[14px] break-words text-fg-secondary">{i.message}</p>
          <p className="mt-1 font-mono text-xs text-fg-muted">{i.culprit}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Dropdown>
            <DropdownTrigger asChild>
              <Button disabled={!canWrite}>
                {i.assignee ? <Avatar name={i.assignee.name} className="size-5 text-[9px]" /> : <UserRound />}
                {i.assignee ? i.assignee.name : 'Assign'}
              </Button>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownLabel>Assign to</DropdownLabel>
              {members.data?.map((m) => (
                <DropdownItem key={m.user.id} onSelect={() => update.mutate({ assignee_id: m.user.id })}>
                  <Avatar name={m.user.name} className="size-5 text-[9px]" /> {m.user.name}
                </DropdownItem>
              ))}
              {i.assignee && (
                <>
                  <DropdownSeparator />
                  <DropdownItem onSelect={() => update.mutate({ assignee_id: null })}>Unassign</DropdownItem>
                </>
              )}
            </DropdownContent>
          </Dropdown>
          {i.status === 'unresolved' ? (
            <>
              <Button disabled={!canWrite} loading={update.isPending && update.variables?.status === 'ignored'} onClick={() => update.mutate({ status: 'ignored' })}>
                <CircleMinus /> Ignore
              </Button>
              <Button variant="primary" disabled={!canWrite} loading={update.isPending && update.variables?.status === 'resolved'} onClick={() => update.mutate({ status: 'resolved' })}>
                <CircleCheck /> Resolve
              </Button>
            </>
          ) : (
            <Button disabled={!canWrite} onClick={() => update.mutate({ status: 'unresolved' })}>
              <RotateCcw /> Mark unresolved
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader title="Frequency" description={`${formatNumber(i.count)} events in the selected range`} actions={<TimeRangePicker />} />
          <CardBody>
            <TimeSeriesChart series={trend} kind="bar" height={160} ariaLabel="Error events over the selected range" format={(v) => formatNumber(v)} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Summary" />
          <CardBody>
            <KeyValue
              items={[
                ['Events (range)', <span className="tabular">{formatNumber(i.count)}</span>],
                ['Events (total)', <span className="tabular">≈ {formatNumber(i.total_count)}</span>],
                ['First seen', <span title={formatDateTime(i.first_seen)}>{timeAgo(i.first_seen)}</span>],
                ['Last seen', <span title={formatDateTime(i.last_seen)}>{timeAgo(i.last_seen)}</span>],
                ['Services', i.services.map((s) => s.name).join(', ')],
                ['Environments', i.environments.join(', ') || '—'],
                ['Assignee', i.assignee?.name ?? 'Unassigned'],
              ]}
            />
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Event</h2>
            {ev && (
              <p className="mt-0.5 text-xs text-fg-muted">
                {formatDateTime(ev.timestamp)} · {ev.service} · {ev.environment} · <Mono>{ev.id.slice(0, 13)}</Mono>
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {ev?.trace_id && (
              <Button size="sm" asChild>
                <Link to={p(`traces/${ev.trace_id}${ev.span_id ? `?span=${ev.span_id}` : ''}`)}>
                  <Waypoints /> View trace
                </Link>
              </Button>
            )}
            {ev && (
              <Button size="sm" asChild>
                <Link to={ev.trace_id ? p(`logs?trace_id=${ev.trace_id}&range=7d`) : p(`logs?service_id=${ev.service_id}&range=custom&from=${Date.parse(ev.timestamp) - 300_000}&to=${Date.parse(ev.timestamp) + 60_000}`)}>
                  <ScrollText /> Related logs
                </Link>
              </Button>
            )}
            <span className="mx-1 h-5 w-px bg-border" />
            <Button size="icon-sm" disabled={index === 0} onClick={() => setIndex((x) => x - 1)} aria-label="Newer event">
              <ChevronLeft />
            </Button>
            <span className="text-xs text-fg-muted tabular">{all.length ? `${index + 1} of ${events.hasNextPage ? `${all.length}+` : all.length}` : '0'}</span>
            <Button size="icon-sm" disabled={index + 1 >= all.length && !events.hasNextPage} onClick={goNext} aria-label="Older event">
              <ChevronRight />
            </Button>
          </div>
        </div>
        {events.isPending ? (
          <CardBody className="pt-4"><Skeleton className="h-60 w-full" /></CardBody>
        ) : events.isError ? (
          <CardBody className="pt-4"><Callout tone="critical">{errorMessage(events.error)}</Callout></CardBody>
        ) : !ev ? (
          <EmptyState title="No events in the last 7 days" />
        ) : (
          <div className="grid gap-6 p-4 xl:grid-cols-[1fr_320px]">
            <div className="min-w-0">
              <h3 className="mb-2 text-[13px] font-semibold">Stack trace</h3>
              <StackTrace frames={ev.stack} />
              {ev.causes.length > 0 && (
                <div className="mt-5">
                  <h3 className="mb-2 text-[13px] font-semibold">Caused by</h3>
                  <ol className="flex flex-col gap-2">
                    {ev.causes.map((c, k) => (
                      <li key={k} className="rounded-md border border-border px-3 py-2">
                        <p className="text-[13px]">
                          <span className="font-semibold">{c.error_type}</span> <span className="text-fg-secondary">{c.message}</span>
                        </p>
                        {c.stack.length > 0 && <div className="mt-2"><StackTrace frames={c.stack} /></div>}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
            <div className="flex flex-col gap-5">
              <div>
                <h3 className="mb-2 text-[13px] font-semibold">Context</h3>
                <KeyValue
                  items={[
                    ['Service', ev.service],
                    ['Environment', ev.environment],
                    ['App version', ev.app_version || '—'],
                    ['Host', ev.hostname],
                    ['SDK', `${ev.sdk_name} ${ev.sdk_version}`],
                    ['Handled', ev.unhandled ? 'No (crash)' : 'Yes'],
                    [
                      'Trace ID',
                      ev.trace_id ? (
                        <span className="inline-flex items-center gap-1">
                          <Link to={p(`traces/${ev.trace_id}${ev.span_id ? `?span=${ev.span_id}` : ''}`)} className="font-mono text-xs text-primary hover:underline">{ev.trace_id.slice(0, 16)}…</Link>
                          <CopyButton value={ev.trace_id} />
                        </span>
                      ) : (
                        '—'
                      ),
                    ],
                  ]}
                />
              </div>
              <div>
                <h3 className="mb-2 text-[13px] font-semibold">Attributes</h3>
                {Object.keys(ev.attributes).length ? (
                  <KeyValue items={Object.entries(ev.attributes).map(([k, v]) => [<Mono>{k}</Mono>, <Mono className="text-fg">{String(v)}</Mono>])} />
                ) : (
                  <p className="text-[13px] text-fg-muted">None</p>
                )}
              </div>
            </div>
          </div>
        )}
      </Card>
    </>
  )
}
