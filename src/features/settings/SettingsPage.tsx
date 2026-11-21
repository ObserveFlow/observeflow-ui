import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useWorkspace } from '@/app/providers/WorkspaceContext'
import { TimeSeriesChart } from '@/components/charts/TimeSeriesChart'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { ConfirmButton } from '@/components/ui/confirm'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Callout, Mono, PageHeader, Skeleton } from '@/components/ui/misc'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/components/ui/toast'
import { DataTable, columnHelper } from '@/components/tables/DataTable'
import { authApi } from '@/features/auth/api'
import { useAuth } from '@/features/auth/AuthProvider'
import { useSubmit } from '@/features/auth/useSubmit'
import { orgApi, orgKeys } from '@/features/organizations/api'
import { useUrlString } from '@/hooks/useUrlState'
import { formatCompact, formatDateTime, formatNumber } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import type { AuditEntry, Role } from '@/types/api'

export default function SettingsPage() {
  const { org, can } = useWorkspace()
  const [tab, setTab] = useUrlString('tab', 'general')
  const admin = can('admin')
  return (
    <>
      <PageHeader title="Organization settings" description={org.name} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="security">Security</TabsTrigger>
          <TabsTrigger value="usage">Usage</TabsTrigger>
          {admin && <TabsTrigger value="audit">Audit log</TabsTrigger>}
          {can('owner') && <TabsTrigger value="instance">Installation</TabsTrigger>}
        </TabsList>
        <TabsContent value="general"><GeneralTab /></TabsContent>
        <TabsContent value="security"><SecurityTab /></TabsContent>
        <TabsContent value="usage"><UsageTab /></TabsContent>
        {admin && <TabsContent value="audit"><AuditTab /></TabsContent>}
        {can('owner') && <TabsContent value="instance"><InstanceTab /></TabsContent>}
      </Tabs>
    </>
  )
}

function useSaveOrg() {
  const { org } = useWorkspace()
  const qc = useQueryClient()
  const { refresh } = useAuth()
  return async () => {
    await qc.invalidateQueries({ queryKey: orgKeys.one(org.id) })
    await refresh()
  }
}

function GeneralTab() {
  const { org, can } = useWorkspace()
  const toast = useToast()
  const navigate = useNavigate()
  const { refresh } = useAuth()
  const saved = useSaveOrg()
  const [name, setName] = useState(org.name)
  const save = useSubmit(() => orgApi.update(org.id, { name }))
  const admin = can('admin')
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <Card>
        <CardHeader title="Organization details" />
        <CardBody>
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              if ((await save.run()).ok) {
                await saved()
                toast.success('Organization updated')
              }
            }}
          >
            <Field label="Name" htmlFor="org-name" error={save.fields.name}>
              <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!admin} />
            </Field>
            <Field label="Slug">
              <Input value={org.slug} disabled />
            </Field>
            <Field label="Organization ID">
              <Mono className="text-fg-secondary">{org.id}</Mono>
            </Field>
            {admin && <div><Button type="submit" variant="primary" loading={save.busy} disabled={name === org.name}>Save</Button></div>}
          </form>
        </CardBody>
      </Card>
      {can('owner') && (
        <Card className="border-critical/40">
          <CardHeader title="Delete organization" description="Deletes every project, service, API key, alert rule and membership. Telemetry is removed by retention." />
          <CardBody>
            <ConfirmButton
              title={`Delete ${org.name}?`}
              description="Every member loses access and every API key stops working. This cannot be undone."
              confirmLabel="Delete organization"
              onConfirm={async () => {
                try {
                  await orgApi.remove(org.id)
                  await refresh()
                  navigate('/')
                } catch (e) {
                  toast.error(errorMessage(e))
                }
              }}
            >
              {(open) => <Button variant="danger-outline" onClick={open}>Delete organization</Button>}
            </ConfirmButton>
          </CardBody>
        </Card>
      )}
    </div>
  )
}

function SecurityTab() {
  const { org, can } = useWorkspace()
  const toast = useToast()
  const saved = useSaveOrg()
  const [s, setS] = useState(org.settings)
  const [domains, setDomains] = useState(org.settings.allowed_email_domains.join(', '))
  const save = useSubmit(() => orgApi.update(org.id, { settings: { ...s, allowed_email_domains: domains.split(/[\s,]+/).filter(Boolean) } }))
  const admin = can('admin')
  return (
    <Card className="max-w-2xl">
      <CardHeader title="Security" description="Applies to every member of this organization." />
      <CardBody>
        <form
          className="flex flex-col gap-5"
          onSubmit={async (e) => {
            e.preventDefault()
            if ((await save.run()).ok) {
              await saved()
              toast.success('Security settings saved')
            }
          }}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[13px] font-medium">Require verified email</p>
              <p className="text-xs text-fg-muted">Members must confirm their email address before they can access data.</p>
            </div>
            <Switch checked={s.require_email_verification} onCheckedChange={(v) => setS((x) => ({ ...x, require_email_verification: v }))} disabled={!admin} label="Require verified email" />
          </div>
          <Field label="Session timeout (minutes)" htmlFor="sess" hint="Signed-in sessions expire after this much inactivity. 15 to 43,200.">
            <Input id="sess" type="number" min={15} max={43200} value={s.session_timeout_minutes} onChange={(e) => setS((x) => ({ ...x, session_timeout_minutes: Number(e.target.value) }))} disabled={!admin} className="w-40" />
          </Field>
          <Field label="Allowed email domains" htmlFor="domains" hint="Only these domains can be invited. Leave empty to allow any.">
            <Input id="domains" value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="example.com, example.org" disabled={!admin} />
          </Field>
          <Field label="Default role for invitations" htmlFor="defrole">
            <NativeSelect id="defrole" value={s.default_member_role} onChange={(e) => setS((x) => ({ ...x, default_member_role: e.target.value as Role }))} disabled={!admin} className="w-40">
              <option value="viewer">Viewer</option>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </NativeSelect>
          </Field>
          <Callout tone="info">Passwords are hashed with Argon2id on the server, sessions use secure HTTP-only cookies, and sign-in and ingestion endpoints are rate limited.</Callout>
          {save.error && <Callout tone="critical">{save.error}</Callout>}
          {admin && <div><Button type="submit" variant="primary" loading={save.busy}>Save security settings</Button></div>}
        </form>
      </CardBody>
    </Card>
  )
}

function UsageTab() {
  const { org } = useWorkspace()
  const [days, setDays] = useState(14)
  const usage = useQuery({ queryKey: orgKeys.usage(org.id, days), queryFn: () => orgApi.usage(org.id, days) })
  const series = useMemo(() => {
    const d = usage.data?.days ?? []
    const at = (date: string) => new Date(date + 'T00:00:00').getTime()
    return [
      { name: 'Logs', points: d.map((x) => [at(x.date), x.logs] as [number, number]) },
      { name: 'Spans', points: d.map((x) => [at(x.date), x.spans] as [number, number]) },
      { name: 'Errors', points: d.map((x) => [at(x.date), x.errors] as [number, number]) },
    ]
  }, [usage.data])
  const t = usage.data?.totals
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <NativeSelect value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-auto" aria-label="Period">
          <option value={7}>Last 7 days</option>
          <option value={14}>Last 14 days</option>
          <option value={30}>Last 30 days</option>
        </NativeSelect>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ['Log events', t?.logs],
            ['Spans', t?.spans],
            ['Error events', t?.errors],
            ['Metric points', t?.metrics],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="rounded-lg border border-border bg-surface px-4 py-3">
            <p className="text-xs text-fg-muted">{k}</p>
            {v === undefined ? <Skeleton className="mt-1 h-7 w-20" /> : <p className="mt-1 text-2xl font-semibold tabular" title={formatNumber(v)}>{formatCompact(v)}</p>}
          </div>
        ))}
      </div>
      <Card>
        <CardHeader title="Ingested events per day" description="All projects in the organization. Useful for sizing storage and retention." />
        <CardBody>{usage.data ? <TimeSeriesChart series={series} kind="bar" format={formatCompact} ariaLabel="Ingested events per day" /> : <Skeleton className="h-[220px] w-full" />}</CardBody>
      </Card>
    </div>
  )
}

const ah = columnHelper<AuditEntry>()

function AuditTab() {
  const { org } = useWorkspace()
  const audit = useQuery({ queryKey: orgKeys.audit(org.id), queryFn: () => orgApi.audit(org.id) })
  const columns = useMemo(
    () => [
      ah.accessor('created_at', { header: 'When', cell: (c) => <span className="whitespace-nowrap text-fg-secondary tabular">{formatDateTime(c.getValue())}</span> }),
      ah.accessor('actor', { header: 'Actor', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
      ah.accessor('action', { header: 'Action', cell: (c) => <Mono>{c.getValue()}</Mono> }),
      ah.accessor('target', { header: 'Target' }),
      ah.accessor('ip', { header: 'IP', cell: (c) => <Mono className="text-fg-muted">{c.getValue()}</Mono> }),
    ],
    [],
  )
  return (
    <Card>
      <CardHeader title="Audit log" description="Management actions in this organization, newest first." />
      <DataTable columns={columns} data={audit.data ?? []} loading={audit.isPending} rowId={(r) => r.id} dense />
    </Card>
  )
}

function InstanceTab() {
  const { status, refresh } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  return (
    <Card className="max-w-2xl">
      <CardHeader title="Installation" description="Settings for this whole ObserveFlow installation, not just this organization." />
      <CardBody className="flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[13px] font-medium">Public sign-up</p>
            <p className="text-xs text-fg-muted">When off, people can only join through an invitation.</p>
          </div>
          <Switch
            checked={!!status?.public_signup}
            disabled={busy}
            label="Public sign-up"
            onCheckedChange={async (v) => {
              setBusy(true)
              try {
                await authApi.updateSystem({ public_signup: v })
                await refresh()
                toast.success(v ? 'Public sign-up enabled' : 'Public sign-up disabled')
              } catch (e) {
                toast.error(errorMessage(e))
              } finally {
                setBusy(false)
              }
            }}
          />
        </div>
        <div className="grid grid-cols-[160px_1fr] gap-y-1.5 text-[13px]">
          <span className="text-fg-muted">Version</span>
          <Mono>{status?.version}</Mono>
          <span className="text-fg-muted">API mode</span>
          <span>{status?.mode === 'mock' ? 'In-browser demo backend' : 'observeflow-server'}</span>
          <span className="text-fg-muted">Email delivery</span>
          <span>{status?.email_delivery ? 'Configured' : 'Not configured: verification and invitation links are logged by the server'}</span>
        </div>
      </CardBody>
    </Card>
  )
}
