import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Bug, Plus, ScrollText, Send, Trash2, Waypoints } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useProject } from '@/app/providers/WorkspaceContext'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { ConfirmButton } from '@/components/ui/confirm'
import { LANGUAGES, LanguageTag } from '@/components/ui/domain'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Callout, EmptyState, KeyValue, Mono } from '@/components/ui/misc'
import { PageSpinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/components/ui/toast'
import { useSubmit } from '@/features/auth/useSubmit'
import { projectKeys } from '@/features/projects/api'
import { useUrlString } from '@/hooks/useUrlState'
import { formatDate, timeAgo } from '@/lib/format'
import { API_MODE } from '@/services/api/client'
import { errorMessage } from '@/services/api/errors'
import type { Language, Service } from '@/types/api'
import { refOf, serviceApi, serviceKeys } from './api'
import { ApiKeyTable } from './ApiKeyTable'
import { CreateKeyDialog } from './CreateKeyDialog'
import { IntegrationStatus } from './IntegrationStatus'
import { SdkInstructions } from './SdkInstructions'

export default function ServiceDetailPage() {
  const { serviceId = '' } = useParams()
  const { p, project } = useProject()
  const service = useQuery({ queryKey: serviceKeys.one(serviceId), queryFn: () => serviceApi.get({ org: project.organization_id, project: project.id, service: serviceId }), refetchInterval: (q) => (q.state.data?.last_seen_at ? false : 4000) })
  const [tab, setTab] = useUrlString('tab', 'setup')
  if (service.isPending) return <PageSpinner />
  if (service.isError)
    return (
      <EmptyState title="Service not found" action={<Button asChild><Link to={p('services')}>Back to services</Link></Button>}>
        {errorMessage(service.error)}
      </EmptyState>
    )
  const s = service.data
  return (
    <>
      <Link to={p('services')} className="mb-3 inline-flex items-center gap-1 text-[13px] text-fg-muted hover:text-fg">
        <ArrowLeft className="size-3.5" /> Services
      </Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{s.name}</h1>
            <IntegrationStatus lastSeen={s.last_seen_at} />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-fg-muted">
            <LanguageTag language={s.integration.language} />
            {s.integration.framework && <span>· {s.integration.framework}</span>}
            {s.description && <span>· {s.description}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" asChild><Link to={p(`errors?service_id=${s.id}`)}><Bug /> Errors</Link></Button>
          <Button size="sm" asChild><Link to={p(`logs?service_id=${s.id}`)}><ScrollText /> Logs</Link></Button>
          <Button size="sm" asChild><Link to={p(`traces?service_id=${s.id}`)}><Waypoints /> Traces</Link></Button>
        </div>
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="setup">Setup</TabsTrigger>
          <TabsTrigger value="keys">API keys</TabsTrigger>
          <TabsTrigger value="environments">Environments</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>
        <TabsContent value="setup"><SetupTab service={s} /></TabsContent>
        <TabsContent value="keys"><KeysTab service={s} /></TabsContent>
        <TabsContent value="environments"><EnvironmentsTab service={s} /></TabsContent>
        <TabsContent value="settings"><SettingsTab service={s} /></TabsContent>
      </Tabs>
    </>
  )
}

function SetupTab({ service }: { service: Service }) {
  const [env, setEnv] = useState(service.environments[0]?.name ?? 'production')
  const qc = useQueryClient()
  const toast = useToast()
  const { can } = useProject()
  const test = useMutation({
    mutationFn: () => serviceApi.testEvent(refOf(service), env),
    onSuccess: () => {
      toast.success('Test events sent: one log and one error')
      qc.invalidateQueries({ queryKey: serviceKeys.one(service.id) })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
      <Card>
        <CardHeader
          title="Install and configure"
          description="Use a key from the API keys tab for the environment you deploy to."
          actions={
            <NativeSelect value={env} onChange={(e) => setEnv(e.target.value)} className="w-auto" aria-label="Environment">
              {service.environments.map((e) => <option key={e.id} value={e.name}>{e.name}</option>)}
            </NativeSelect>
          }
        />
        <CardBody>
          <SdkInstructions language={service.integration.language} service={service.name} environment={env} publicKey={service.integration.language === 'react' || service.integration.language === 'javascript'} />
        </CardBody>
      </Card>
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader title="Integration" />
          <CardBody>
            <KeyValue
              items={[
                ['Status', <IntegrationStatus lastSeen={service.last_seen_at} />],
                ['Last event', timeAgo(service.last_seen_at)],
                ['SDK', <Mono>{service.integration.sdk_name} {service.integration.sdk_version}</Mono>],
                ['Language', <LanguageTag language={service.integration.language} />],
                ['Framework', service.integration.framework || '—'],
                ['Created', formatDate(service.created_at)],
                ['Service ID', <Mono className="text-xs">{service.id}</Mono>],
              ]}
            />
            {API_MODE === 'mock' && can('member') && (
              <Button className="mt-4 w-full" onClick={() => test.mutate()} loading={test.isPending}>
                <Send /> Send a test event
              </Button>
            )}
          </CardBody>
        </Card>
        <Callout tone="info" title="Language is metadata">
          The language only picks these instructions. The ingestion API accepts telemetry from any language, and one project can mix languages freely.
        </Callout>
      </div>
    </div>
  )
}

function KeysTab({ service }: { service: Service }) {
  const { can, project } = useProject()
  const keys = useQuery({ queryKey: serviceKeys.keys(service.id), queryFn: () => serviceApi.keys(refOf(service)) })
  const [open, setOpen] = useState(false)
  return (
    <Card>
      <CardHeader
        title="Ingestion keys"
        description="One or more keys per environment. Rotate a key to replace it without downtime: deploy the new key, then the old one is already revoked."
        actions={can('admin') && <Button variant="primary" size="sm" onClick={() => setOpen(true)} disabled={!service.environments.length}><Plus /> Create key</Button>}
      />
      <ApiKeyTable keys={keys.data ?? []} loading={keys.isPending} services={[service]} canManage={can('admin')} projectId={project.id} />
      <CreateKeyDialog service={service} open={open} onOpenChange={setOpen} />
    </Card>
  )
}

function EnvironmentsTab({ service }: { service: Service }) {
  const { can } = useProject()
  const qc = useQueryClient()
  const toast = useToast()
  const [name, setName] = useState('')
  const add = useSubmit((n: string) => serviceApi.addEnvironment(refOf(service), n))
  const refresh = () => qc.invalidateQueries({ queryKey: serviceKeys.one(service.id) }).then(() => qc.invalidateQueries({ queryKey: serviceKeys.list(service.project_id) }))
  return (
    <Card>
      <CardHeader title="Environments" description="Where this service runs. Telemetry is tagged with the environment of the key that sent it." />
      <ul className="divide-y divide-border border-t border-border">
        {service.environments.map((e) => (
          <li key={e.id} className="flex items-center gap-3 px-4 py-2.5">
            <Badge tone="outline">{e.name}</Badge>
            <span className="flex-1 text-xs text-fg-muted">added {timeAgo(e.created_at)}</span>
            {can('admin') && (
              <ConfirmButton
                title="Remove environment"
                description={<>Remove <b>{e.name}</b> from {service.name}? Revoke its active keys first.</>}
                confirmLabel="Remove"
                onConfirm={async () => {
                  try {
                    await serviceApi.removeEnvironment(refOf(service), e.id)
                    await refresh()
                  } catch (err) {
                    toast.error(errorMessage(err))
                  }
                }}
              >
                {(open) => <Button variant="ghost" size="icon-sm" onClick={open} aria-label={`Remove ${e.name}`}><Trash2 /></Button>}
              </ConfirmButton>
            )}
          </li>
        ))}
      </ul>
      {can('admin') && (
        <form
          className="flex items-start gap-2 border-t border-border p-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if ((await add.run(name)).ok) {
              setName('')
              await refresh()
            }
          }}
        >
          <Field label="" error={add.fields.name ?? add.error ?? undefined} className="flex-1">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. qa, eu-production" aria-label="New environment name" />
          </Field>
          <Button type="submit" loading={add.busy} disabled={!name.trim()}><Plus /> Add environment</Button>
        </form>
      )}
    </Card>
  )
}

function SettingsTab({ service }: { service: Service }) {
  const { can, p, project, org } = useProject()
  const qc = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()
  const [form, setForm] = useState({ description: service.description, language: service.integration.language, framework: service.integration.framework })
  const save = useSubmit(() => serviceApi.update(refOf(service), form))
  const admin = can('admin')
  const lang = LANGUAGES.find((l) => l.value === form.language)
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <Card>
        <CardHeader title="Details" />
        <CardBody>
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              if ((await save.run()).ok) {
                toast.success('Service updated')
                qc.invalidateQueries({ queryKey: serviceKeys.one(service.id) })
                qc.invalidateQueries({ queryKey: serviceKeys.list(project.id) })
              }
            }}
          >
            <Field label="Name" hint="Names can't change because SDKs report them.">
              <Input value={service.name} disabled />
            </Field>
            <Field label="Description" htmlFor="s-desc">
              <Input id="s-desc" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} disabled={!admin} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Language" htmlFor="s-lang">
                <NativeSelect id="s-lang" value={form.language} onChange={(e) => setForm((f) => ({ ...f, language: e.target.value as Language }))} disabled={!admin}>
                  {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Framework" htmlFor="s-fw">
                <Input id="s-fw" list="s-fw-list" value={form.framework} onChange={(e) => setForm((f) => ({ ...f, framework: e.target.value }))} disabled={!admin} />
                <datalist id="s-fw-list">{lang?.frameworks.map((f) => <option key={f} value={f} />)}</datalist>
              </Field>
            </div>
            {save.error && <Callout tone="critical">{save.error}</Callout>}
            {admin && <div><Button type="submit" variant="primary" loading={save.busy}>Save changes</Button></div>}
          </form>
        </CardBody>
      </Card>
      {API_MODE === 'mock' && admin && <SampleTraffic service={service} />}
      {admin && (
        <Card className="border-critical/40">
          <CardHeader title="Delete service" description="Deletes its environments and revokes its keys. Stored telemetry is removed by retention." />
          <CardBody>
            <ConfirmButton
              title={`Delete ${service.name}?`}
              description="Its API keys stop working immediately. This cannot be undone."
              confirmLabel="Delete service"
              onConfirm={async () => {
                try {
                  await serviceApi.remove(refOf(service))
                  await qc.invalidateQueries({ queryKey: serviceKeys.list(project.id) })
                  await qc.invalidateQueries({ queryKey: projectKeys.list(org.id) })
                  navigate(p('services'))
                } catch (e) {
                  toast.error(errorMessage(e))
                }
              }}
            >
              {(open) => <Button variant="danger-outline" onClick={open}><Trash2 /> Delete service</Button>}
            </ConfirmButton>
          </CardBody>
        </Card>
      )}
    </div>
  )
}

/** Mock only: turns synthetic traffic on, so new services have data to explore. */
function SampleTraffic({ service }: { service: Service }) {
  const qc = useQueryClient()
  const [on, setOn] = useState(service.last_seen_at !== null)
  const m = useMutation({
    mutationFn: (enabled: boolean) => serviceApi.sampleTraffic(refOf(service), enabled),
    onSuccess: (_, enabled) => {
      setOn(enabled)
      qc.invalidateQueries()
    },
  })
  return (
    <Card>
      <CardHeader title="Demo: sample traffic" description="Generates synthetic requests, logs, errors and traces for this service, starting six hours ago. Only available with the demo backend." actions={<Switch checked={on} onCheckedChange={(v) => m.mutate(v)} disabled={m.isPending} label="Sample traffic" />} />
    </Card>
  )
}
