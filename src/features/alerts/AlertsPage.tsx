import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Hash, Mail, MoreHorizontal, Pencil, Plus, Send, Trash2, Webhook, Siren } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useProject } from '@/app/providers/WorkspaceContext'
import { TimeRangePicker } from '@/components/filters/TimeRangePicker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ConfirmButton } from '@/components/ui/confirm'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from '@/components/ui/dropdown'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Callout, EmptyState, PageHeader } from '@/components/ui/misc'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/components/ui/toast'
import { DataTable, columnHelper } from '@/components/tables/DataTable'
import { useSubmit } from '@/features/auth/useSubmit'
import { useTimeRange } from '@/hooks/useTimeRange'
import { useUrlString } from '@/hooks/useUrlState'
import { formatDateTime, formatDuration, timeAgo } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import type { AlertEvent, AlertRule, AlertRuleType, DestinationType, NotificationDestination } from '@/types/api'
import { alertApi, type RuleInput } from './api'

const TYPE_LABEL: Record<AlertRuleType, string> = {
  error_rate: 'Error rate',
  latency: 'High latency',
  critical_error: 'Critical error',
  availability: 'Service availability',
}

function condition(r: Pick<AlertRule, 'type' | 'threshold' | 'window_minutes'>): string {
  switch (r.type) {
    case 'error_rate':
      return `error rate > ${r.threshold}% over ${r.window_minutes} min`
    case 'latency':
      return `p95 > ${r.threshold} ms over ${r.window_minutes} min`
    case 'critical_error':
      return `any unhandled crash (${r.window_minutes} min dedupe)`
    case 'availability':
      return `no telemetry for ${r.threshold} min`
  }
}

const DEST_ICON: Record<DestinationType, React.ReactNode> = { email: <Mail />, slack: <Hash />, webhook: <Webhook />, pagerduty: <Siren /> }

export default function AlertsPage() {
  const [tab, setTab] = useUrlString('tab', 'rules')
  return (
    <>
      <PageHeader title="Alerts" description="Get notified when errors, latency or availability cross a threshold." />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="rules">Rules</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
          <TabsTrigger value="destinations">Notification destinations</TabsTrigger>
        </TabsList>
        <TabsContent value="rules"><RulesTab /></TabsContent>
        <TabsContent value="history"><HistoryTab /></TabsContent>
        <TabsContent value="destinations"><DestinationsTab /></TabsContent>
      </Tabs>
    </>
  )
}

const rh = columnHelper<AlertRule>()

function RulesTab() {
  const { project, org, services, can } = useProject()
  const qc = useQueryClient()
  const toast = useToast()
  const rules = useQuery({ queryKey: ['alert-rules', project.id], queryFn: () => alertApi.rules(org.id, project.id) })
  const dests = useQuery({ queryKey: ['destinations', org.id], queryFn: () => alertApi.destinations(org.id) })
  const [editing, setEditing] = useState<AlertRule | 'new' | null>(null)
  const toggle = useMutation({
    mutationFn: (r: AlertRule) => alertApi.updateRule(org.id, project.id, r.id, { enabled: !r.enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['alert-rules', project.id] }),
    onError: (e) => toast.error(errorMessage(e)),
  })
  const canWrite = can('member')
  const columns = useMemo(
    () => [
      rh.accessor('name', {
        header: 'Rule',
        cell: (c) => (
          <div>
            <p className="font-medium">{c.getValue()}</p>
            <p className="text-xs text-fg-muted">{condition(c.row.original)}</p>
          </div>
        ),
      }),
      rh.accessor('type', { header: 'Type', cell: (c) => TYPE_LABEL[c.getValue()] }),
      rh.accessor('service_id', {
        header: 'Scope',
        enableSorting: false,
        cell: (c) => (
          <span className="text-fg-secondary">
            {services.find((s) => s.id === c.getValue())?.name ?? 'All services'} · {c.row.original.environment ?? 'all envs'}
          </span>
        ),
      }),
      rh.accessor('severity', { header: 'Severity', cell: (c) => <Badge tone={c.getValue() === 'critical' ? 'critical' : 'warning'} className="capitalize">{c.getValue()}</Badge> }),
      rh.accessor('destination_ids', {
        header: 'Notifies',
        enableSorting: false,
        cell: (c) => <span className="text-fg-secondary">{c.getValue().map((id) => dests.data?.find((d) => d.id === id)?.name).filter(Boolean).join(', ') || '—'}</span>,
      }),
      rh.accessor('state', {
        header: 'State',
        cell: (c) => (!c.row.original.enabled ? <Badge tone="neutral">Disabled</Badge> : c.getValue() === 'firing' ? <Badge tone="critical"><Bell /> Firing</Badge> : <Badge tone="good">OK</Badge>),
      }),
      rh.display({
        id: 'enabled',
        header: 'On',
        cell: (c) => (
          <span onClick={(e) => e.stopPropagation()}>
            <Switch checked={c.row.original.enabled} onCheckedChange={() => toggle.mutate(c.row.original)} disabled={!canWrite} label={`Enable ${c.row.original.name}`} />
          </span>
        ),
      }),
      rh.display({
        id: 'actions',
        header: '',
        cell: (c) =>
          canWrite && (
            <span onClick={(e) => e.stopPropagation()}>
              <RuleActions rule={c.row.original} onEdit={() => setEditing(c.row.original)} />
            </span>
          ),
      }),
    ],
    [services, dests.data, canWrite, toggle],
  )
  return (
    <>
      <div className="mb-3 flex justify-end">
        {canWrite && (
          <Button variant="primary" onClick={() => setEditing('new')}>
            <Plus /> New rule
          </Button>
        )}
      </div>
      {rules.isError && <Callout tone="critical" className="mb-3">{errorMessage(rules.error)}</Callout>}
      <Card>
        <DataTable
          columns={columns}
          data={rules.data ?? []}
          loading={rules.isPending}
          rowId={(r) => r.id}
          onRowClick={canWrite ? (r) => setEditing(r) : undefined}
          empty={<EmptyState icon={<Bell />} title="No alert rules yet">Create a rule to be notified about error spikes, slow responses or silent services.</EmptyState>}
        />
      </Card>
      {editing && <RuleDialog rule={editing === 'new' ? null : editing} destinations={dests.data ?? []} onClose={() => setEditing(null)} />}
    </>
  )
}

function RuleActions({ rule, onEdit }: { rule: AlertRule; onEdit: () => void }) {
  const { project } = useProject()
  const qc = useQueryClient()
  return (
    <ConfirmButton title="Delete alert rule" description={<>Delete <b>{rule.name}</b>? Its history is kept.</>} confirmLabel="Delete rule" onConfirm={async () => { await alertApi.deleteRule(project.organization_id, project.id, rule.id); await qc.invalidateQueries({ queryKey: ['alert-rules', project.id] }) }}>
      {(open) => (
        <Dropdown>
          <DropdownTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Rule actions"><MoreHorizontal /></Button>
          </DropdownTrigger>
          <DropdownContent>
            <DropdownItem onSelect={onEdit}><Pencil /> Edit</DropdownItem>
            <DropdownItem danger onSelect={open}><Trash2 /> Delete</DropdownItem>
          </DropdownContent>
        </Dropdown>
      )}
    </ConfirmButton>
  )
}

function RuleDialog({ rule, destinations, onClose }: { rule: AlertRule | null; destinations: NotificationDestination[]; onClose: () => void }) {
  const { project, services } = useProject()
  const qc = useQueryClient()
  const [v, setV] = useState<RuleInput>(
    rule ?? { name: '', type: 'error_rate', service_id: null, environment: 'production', threshold: 2, window_minutes: 5, severity: 'critical', destination_ids: [], enabled: true },
  )
  const submit = useSubmit(() => (rule ? alertApi.updateRule(project.organization_id, project.id, rule.id, v) : alertApi.createRule(project.organization_id, project.id, v)))
  const set = <K extends keyof RuleInput>(k: K, val: RuleInput[K]) => setV((x) => ({ ...x, [k]: val }))
  const envs = [...new Set(services.flatMap((s) => s.environments.map((e) => e.name)))]
  const thresholdLabel = { error_rate: 'Error rate above (%)', latency: 'p95 latency above (ms)', critical_error: 'Crashes', availability: 'Minutes without telemetry' }[v.type]
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={rule ? 'Edit alert rule' : 'New alert rule'}
        className="max-w-xl"
        footer={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="primary"
              loading={submit.busy}
              onClick={async () => {
                if ((await submit.run()).ok) {
                  await qc.invalidateQueries({ queryKey: ['alert-rules', project.id] })
                  onClose()
                }
              }}
            >
              {rule ? 'Save rule' : 'Create rule'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Name" htmlFor="rule-name" error={submit.fields.name}>
            <Input id="rule-name" value={v.name} onChange={(e) => set('name', e.target.value)} placeholder="API error rate above 2%" autoFocus />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type" htmlFor="rule-type">
              <NativeSelect id="rule-type" value={v.type} onChange={(e) => { const t = e.target.value as AlertRuleType; setV((x) => ({ ...x, type: t, threshold: { error_rate: 2, latency: 800, critical_error: 1, availability: 10 }[t] })) }}>
                {Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Severity" htmlFor="rule-sev">
              <NativeSelect id="rule-sev" value={v.severity} onChange={(e) => set('severity', e.target.value as RuleInput['severity'])}>
                <option value="critical">Critical</option>
                <option value="warning">Warning</option>
              </NativeSelect>
            </Field>
            <Field label="Service" htmlFor="rule-svc">
              <NativeSelect id="rule-svc" value={v.service_id ?? ''} onChange={(e) => set('service_id', e.target.value || null)}>
                <option value="">All services</option>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Environment" htmlFor="rule-env">
              <NativeSelect id="rule-env" value={v.environment ?? ''} onChange={(e) => set('environment', e.target.value || null)}>
                <option value="">All environments</option>
                {envs.map((e) => <option key={e} value={e}>{e}</option>)}
              </NativeSelect>
            </Field>
            {v.type !== 'critical_error' && (
              <Field label={thresholdLabel} htmlFor="rule-th" error={submit.fields.threshold}>
                <Input id="rule-th" type="number" min={0} step="any" value={v.threshold} onChange={(e) => set('threshold', Number(e.target.value))} />
              </Field>
            )}
            <Field label="Evaluation window (minutes)" htmlFor="rule-win" error={submit.fields.window_minutes}>
              <Input id="rule-win" type="number" min={1} max={1440} value={v.window_minutes} onChange={(e) => set('window_minutes', Number(e.target.value))} />
            </Field>
          </div>
          <Field label="Notify" hint={destinations.length ? undefined : 'Add destinations on the Notification destinations tab.'}>
            <div className="flex flex-wrap gap-2">
              {destinations.map((d) => {
                const on = v.destination_ids.includes(d.id)
                return (
                  <button
                    type="button"
                    key={d.id}
                    aria-pressed={on}
                    onClick={() => set('destination_ids', on ? v.destination_ids.filter((x) => x !== d.id) : [...v.destination_ids, d.id])}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] [&_svg]:size-3.5 ${on ? 'border-primary bg-info-soft text-info-text' : 'border-border-strong text-fg-secondary hover:bg-surface-2'}`}
                  >
                    {DEST_ICON[d.type]} {d.name}
                  </button>
                )
              })}
            </div>
          </Field>
          <p className="rounded-md bg-surface-2 px-3 py-2 text-[13px] text-fg-secondary">
            Fires when <b>{condition(v)}</b> for {services.find((s) => s.id === v.service_id)?.name ?? 'any service'} in {v.environment ?? 'any environment'}.
          </p>
          {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical">{submit.error}</Callout>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

const hh = columnHelper<AlertEvent>()

function HistoryTab() {
  const { project } = useProject()
  const [range] = useTimeRange()
  const history = useQuery({ queryKey: ['alert-history', project.id, range.from, range.to], queryFn: () => alertApi.history(project.organization_id, project.id, range.from, range.to) })
  const columns = useMemo(
    () => [
      hh.accessor('state', { header: 'State', cell: (c) => (c.getValue() === 'firing' ? <Badge tone="critical"><Bell /> Firing</Badge> : <Badge tone="good">Resolved</Badge>) }),
      hh.accessor('rule_name', { header: 'Rule', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
      hh.accessor('severity', { header: 'Severity', cell: (c) => <Badge tone={c.getValue() === 'critical' ? 'critical' : 'warning'} className="capitalize">{c.getValue()}</Badge> }),
      hh.accessor('value', { header: 'Observed', enableSorting: false }),
      hh.accessor('triggered_at', { header: 'Triggered', cell: (c) => <span title={formatDateTime(c.getValue())} className="whitespace-nowrap">{timeAgo(c.getValue())}</span> }),
      hh.accessor('resolved_at', {
        header: 'Duration',
        enableSorting: false,
        cell: (c) => <span className="text-fg-secondary tabular">{formatDuration((c.getValue() ? Date.parse(c.getValue()!) : Date.now()) - Date.parse(c.row.original.triggered_at))}{c.getValue() ? '' : ' so far'}</span>,
      }),
    ],
    [],
  )
  return (
    <>
      <div className="mb-3 flex justify-end"><TimeRangePicker /></div>
      <Card>
        <DataTable columns={columns} data={history.data ?? []} loading={history.isPending} rowId={(r) => r.id} empty={<EmptyState icon={<Bell />} title="No alerts fired in this time range" />} />
      </Card>
    </>
  )
}

function DestinationsTab() {
  const { org, can } = useProject()
  const qc = useQueryClient()
  const toast = useToast()
  const dests = useQuery({ queryKey: ['destinations', org.id], queryFn: () => alertApi.destinations(org.id) })
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState<{ type: DestinationType; name: string; target: string }>({ type: 'email', name: '', target: '' })
  const submit = useSubmit(() => alertApi.createDestination(org.id, form))
  const placeholder = { email: 'oncall@example.com', slack: 'https://hooks.slack.com/services/…', webhook: 'https://example.com/hooks/observeflow', pagerduty: 'PagerDuty integration key' }[form.type]
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-[13px] text-fg-muted">Destinations are shared by all projects in {org.name}.</p>
        {can('admin') && (
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus /> Add destination
          </Button>
        )}
      </div>
      <Card>
        {dests.data?.length === 0 && <EmptyState icon={<Send />} title="No destinations yet" />}
        <ul className="divide-y divide-border">
          {dests.data?.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="flex size-8 items-center justify-center rounded-md bg-surface-2 text-fg-secondary [&_svg]:size-4">{DEST_ICON[d.type]}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium">{d.name}</p>
                <p className="truncate font-mono text-xs text-fg-muted">{d.type === 'email' ? d.target : d.target.replace(/(https:\/\/[^/]+\/).+/, '$1…')}</p>
              </div>
              <Badge tone="outline" className="capitalize">{d.type}</Badge>
              <Button size="sm" onClick={async () => { try { await alertApi.testDestination(org.id, d.id); toast.success(`Test notification sent to ${d.name}`) } catch (e) { toast.error(errorMessage(e)) } }}>
                <Send /> Test
              </Button>
              {can('admin') && (
                <ConfirmButton title="Remove destination" description={<>Remove <b>{d.name}</b>? Rules that use it stop notifying it.</>} confirmLabel="Remove" onConfirm={async () => { await alertApi.deleteDestination(org.id, d.id); await qc.invalidateQueries({ queryKey: ['destinations', org.id] }) }}>
                  {(open) => <Button size="icon-sm" variant="ghost" onClick={open} aria-label={`Remove ${d.name}`}><Trash2 /></Button>}
                </ConfirmButton>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent
          title="Add notification destination"
          footer={
            <>
              <Button onClick={() => setAdding(false)}>Cancel</Button>
              <Button variant="primary" loading={submit.busy} onClick={async () => { if ((await submit.run()).ok) { await qc.invalidateQueries({ queryKey: ['destinations', org.id] }); setAdding(false); setForm({ type: 'email', name: '', target: '' }) } }}>
                Add destination
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <Field label="Type" htmlFor="d-type">
              <NativeSelect id="d-type" value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as DestinationType }))}>
                <option value="email">Email</option>
                <option value="slack">Slack (incoming webhook)</option>
                <option value="webhook">Webhook</option>
                <option value="pagerduty">PagerDuty</option>
              </NativeSelect>
            </Field>
            <Field label="Name" htmlFor="d-name" error={submit.fields.name}>
              <Input id="d-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="On-call" />
            </Field>
            <Field label={form.type === 'email' ? 'Email address' : form.type === 'pagerduty' ? 'Integration key' : 'URL'} htmlFor="d-target" error={submit.fields.target}>
              <Input id="d-target" value={form.target} onChange={(e) => setForm((f) => ({ ...f, target: e.target.value }))} placeholder={placeholder} />
            </Field>
            {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical">{submit.error}</Callout>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
