import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, CircleCheck, Radio } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { rememberProject } from '@/app/providers/WorkspaceContext'
import { Logo } from '@/components/navigation/Logo'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Callout } from '@/components/ui/misc'
import { Spinner } from '@/components/ui/spinner'
import { useAuth } from '@/features/auth/AuthProvider'
import { useSubmit } from '@/features/auth/useSubmit'
import { orgApi } from '@/features/organizations/api'
import { projectApi, projectKeys } from '@/features/projects/api'
import { serviceApi, serviceKeys, type ServiceRef } from '@/features/services/api'
import { SdkInstructions } from '@/features/services/SdkInstructions'
import { SecretReveal } from '@/features/services/SecretReveal'
import { emptyService, ServiceFields } from '@/features/services/ServiceForm'
import { API_MODE } from '@/services/api/client'
import { cn } from '@/lib/utils'
import type { CreatedApiKey } from '@/types/api'

const STEPS = [
  { id: 'org', label: 'Organization' },
  { id: 'project', label: 'Project' },
  { id: 'service', label: 'Service' },
  { id: 'key', label: 'API key' },
  { id: 'install', label: 'Install SDK' },
] as const
type StepId = (typeof STEPS)[number]['id']

export default function OnboardingPage() {
  const [params, setParams] = useSearchParams()
  const { session, refresh } = useAuth()
  const navigate = useNavigate()
  const firstOrg = session?.memberships[0]?.organization
  const orgId = params.get('org') ?? (params.get('step') ? firstOrg?.id : undefined) ?? ''
  const projectId = params.get('project') ?? ''
  const serviceId = params.get('service') ?? ''
  const step: StepId = (params.get('step') as StepId) || (orgId ? 'project' : 'org')
  const go = (next: StepId, extra: Record<string, string> = {}) =>
    setParams((prev) => {
      const n = new URLSearchParams(prev)
      n.set('step', next)
      if (orgId) n.set('org', orgId)
      for (const [k, v] of Object.entries(extra)) n.set(k, v)
      return n
    })
  const idx = STEPS.findIndex((s) => s.id === step)

  return (
    <div className="min-h-full bg-background px-4 py-8">
      <div className="mx-auto max-w-2xl">
        <div className="mb-8 flex items-center justify-between">
          <Logo className="text-lg" />
          {firstOrg && (
            <Button variant="ghost" size="sm" onClick={() => navigate('/')}>
              Skip for now
            </Button>
          )}
        </div>
        <ol className="mb-6 flex items-center gap-2" aria-label="Setup progress">
          {STEPS.map((s, i) => (
            <li key={s.id} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                  i < idx ? 'bg-primary text-white' : i === idx ? 'border-2 border-primary text-primary' : 'border border-border-strong text-fg-muted',
                )}
                aria-current={i === idx ? 'step' : undefined}
              >
                {i < idx ? <Check className="size-3.5" /> : i + 1}
              </span>
              <span className={cn('hidden text-[13px] sm:inline', i === idx ? 'font-medium' : 'text-fg-muted')}>{s.label}</span>
              {i < STEPS.length - 1 && <span className="h-px flex-1 bg-border" />}
            </li>
          ))}
        </ol>
        <Card className="p-6">
          {step === 'org' && (
            <OrgStep
              onDone={async (id) => {
                await refresh()
                setParams({ step: 'project', org: id })
              }}
            />
          )}
          {step === 'project' && orgId && <ProjectStep orgId={orgId} onDone={(id) => go('service', { project: id })} />}
          {step === 'service' && projectId && <ServiceStep orgId={orgId} projectId={projectId} onDone={(id) => go('key', { service: id })} />}
          {step === 'key' && serviceId && <KeyStep svcRef={{ org: orgId, project: projectId, service: serviceId }} onDone={(secret, env) => go('install', { env, ...(secret ? { k: '1' } : {}) })} />}
          {step === 'install' && serviceId && (
            <InstallStep
              svcRef={{ org: orgId, project: projectId, service: serviceId }}
              env={params.get('env') ?? 'production'}
              onAddAnother={() => go('service')}
              onFinish={() => {
                rememberProject(orgId, projectId)
                navigate(`/o/${orgId}/p/${projectId}/overview`)
              }}
            />
          )}
        </Card>
      </div>
    </div>
  )
}

function OrgStep({ onDone }: { onDone: (id: string) => void }) {
  const [name, setName] = useState('')
  const submit = useSubmit(orgApi.create)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const r = await submit.run(name)
        if (r.ok) onDone(r.value.id)
      }}
    >
      <h1 className="text-lg font-semibold">Create your organization</h1>
      <p className="mt-1 mb-5 text-[13px] text-fg-muted">Your team, projects and API keys live inside an organization. You can invite people after setup.</p>
      <Field label="Organization name" htmlFor="org" error={submit.fields.name ?? submit.error ?? undefined}>
        <Input id="org" value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Corp" autoFocus />
      </Field>
      <div className="mt-6 flex justify-end">
        <Button type="submit" variant="primary" loading={submit.busy} disabled={name.trim().length < 2}>
          Continue
        </Button>
      </div>
    </form>
  )
}

function ProjectStep({ orgId, onDone }: { orgId: string; onDone: (id: string) => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const submit = useSubmit((b: { name: string; description: string }) => projectApi.create(orgId, b))
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const r = await submit.run({ name, description })
        if (r.ok) {
          await qc.invalidateQueries({ queryKey: projectKeys.list(orgId) })
          onDone(r.value.id)
        }
      }}
    >
      <h1 className="text-lg font-semibold">Create your first project</h1>
      <p className="mt-1 mb-5 text-[13px] text-fg-muted">A project is a product or application, for example “Booking Platform”. One project can contain a Go API, a React frontend, a Python service and more.</p>
      <div className="flex flex-col gap-4">
        <Field label="Project name" htmlFor="project" error={submit.fields.name}>
          <Input id="project" value={name} onChange={(e) => setName(e.target.value)} placeholder="Booking Platform" autoFocus />
        </Field>
        <Field label="Description" htmlFor="desc" hint="Optional.">
          <Textarea id="desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
        </Field>
        {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical">{submit.error}</Callout>}
      </div>
      <div className="mt-6 flex justify-end">
        <Button type="submit" variant="primary" loading={submit.busy} disabled={name.trim().length < 2}>
          Continue
        </Button>
      </div>
    </form>
  )
}

function ServiceStep({ orgId, projectId, onDone }: { orgId: string; projectId: string; onDone: (id: string) => void }) {
  const qc = useQueryClient()
  const [value, setValue] = useState(emptyService)
  const submit = useSubmit((v: typeof value) => serviceApi.create(orgId, projectId, v))
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const r = await submit.run(value)
        if (r.ok) {
          await qc.invalidateQueries({ queryKey: serviceKeys.list(projectId) })
          await qc.invalidateQueries({ queryKey: ['projects'] })
          onDone(r.value.id)
        }
      }}
    >
      <h1 className="text-lg font-semibold">Add your first service</h1>
      <p className="mt-1 mb-5 text-[13px] text-fg-muted">A service is one independently deployed component, such as an API or a web app. You can add more services, in other languages, later.</p>
      <ServiceFields value={value} onChange={setValue} errors={submit.fields} />
      {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical" className="mt-4">{submit.error}</Callout>}
      <div className="mt-6 flex justify-end">
        <Button type="submit" variant="primary" loading={submit.busy} disabled={!value.name || !value.environments.length}>
          Continue
        </Button>
      </div>
    </form>
  )
}

function KeyStep({ svcRef, onDone }: { svcRef: ServiceRef; onDone: (secret: string, env: string) => void }) {
  const serviceId = svcRef.service
  const service = useQuery({ queryKey: ['service', serviceId], queryFn: () => serviceApi.get(svcRef) })
  const [envId, setEnvId] = useState('')
  const [origins, setOrigins] = useState('')
  const [created, setCreated] = useState<CreatedApiKey | null>(null)
  const qc = useQueryClient()
  const s = service.data
  const browser = s?.integration.language === 'react' || s?.integration.language === 'javascript'
  const submit = useSubmit(() => serviceApi.createKey(svcRef, { environment_id: envId || s!.environments[0].id, kind: browser ? 'public' : 'secret', allowed_origins: origins.split(/[\s,]+/).filter(Boolean) }))
  if (!s) return <Spinner />
  return (
    <div>
      <h1 className="text-lg font-semibold">Generate an ingestion key</h1>
      <p className="mt-1 mb-5 text-[13px] text-fg-muted">
        {s.name} uses this key to send telemetry. It can only submit data: it cannot read anything or change settings.
      </p>
      {created ? (
        <>
          <SecretReveal secret={created.secret} />
          <div className="mt-6 flex justify-end">
            <Button
              variant="primary"
              onClick={() => {
                sessionStorage.setItem('of.onboarding.key', created.secret)
                qc.invalidateQueries({ queryKey: ['service', serviceId] })
                onDone(created.secret, created.api_key.environment)
              }}
            >
              Continue
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Environment" htmlFor="env">
            <NativeSelect id="env" value={envId || s.environments[0]?.id} onChange={(e) => setEnvId(e.target.value)}>
              {s.environments.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {browser && (
            <Field label="Allowed origins" htmlFor="origins" error={submit.fields.allowed_origins} hint="This is a browser service, so its key is public. List the sites allowed to use it.">
              <Input id="origins" value={origins} onChange={(e) => setOrigins(e.target.value)} placeholder="https://app.example.com" />
            </Field>
          )}
          {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical">{submit.error}</Callout>}
          <div className="mt-2 flex justify-end">
            <Button
              variant="primary"
              loading={submit.busy}
              onClick={async () => {
                const r = await submit.run()
                if (r.ok) setCreated(r.value)
              }}
            >
              Generate key
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function InstallStep({ svcRef, env, onFinish, onAddAnother }: { svcRef: ServiceRef; env: string; onFinish: () => void; onAddAnother: () => void }) {
  const serviceId = svcRef.service
  const [waiting, setWaiting] = useState(true)
  const service = useQuery({
    queryKey: ['service', serviceId, 'onboarding'],
    queryFn: () => serviceApi.get(svcRef),
    refetchInterval: waiting ? 2500 : false,
  })
  const s = service.data
  const received = !!s?.last_seen_at
  useEffect(() => {
    if (received) setWaiting(false)
  }, [received])
  const [sending, setSending] = useState(false)
  if (!s) return <Spinner />
  const key = sessionStorage.getItem('of.onboarding.key') ?? undefined
  return (
    <div>
      <h1 className="text-lg font-semibold">Send your first event</h1>
      <p className="mt-1 mb-5 text-[13px] text-fg-muted">Install the SDK in {s.name}, deploy it with the key, and trigger an error or log.</p>
      <SdkInstructions language={s.integration.language} service={s.name} environment={env} apiKey={key} publicKey={s.integration.language === 'react' || s.integration.language === 'javascript'} />
      <div className={cn('mt-6 flex flex-wrap items-center gap-3 rounded-md border p-3', received ? 'border-good bg-good-soft' : 'border-border bg-surface-2')}>
        {received ? <CircleCheck className="size-5 text-good-text" /> : <Radio className="size-5 animate-pulse text-primary" />}
        <div className="flex-1 text-[13px]">
          {received ? <span className="font-medium text-good-text">First event received. {s.name} is connected.</span> : <span>Waiting for the first event from {s.name}…</span>}
        </div>
        {!received && API_MODE === 'mock' && (
          <Button
            size="sm"
            loading={sending}
            onClick={async () => {
              setSending(true)
              try {
                await serviceApi.testEvent(svcRef, env)
                await service.refetch()
              } finally {
                setSending(false)
              }
            }}
          >
            Send a test event
          </Button>
        )}
      </div>
      <div className="mt-6 flex justify-between">
        <Button variant="ghost" onClick={onAddAnother}>
          Add another service
        </Button>
        <Button variant="primary" onClick={onFinish}>
          {received ? 'Open dashboard' : 'Skip and open dashboard'}
        </Button>
      </div>
    </div>
  )
}
