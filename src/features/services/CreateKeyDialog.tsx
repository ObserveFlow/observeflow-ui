import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Callout } from '@/components/ui/misc'
import { useSubmit } from '@/features/auth/useSubmit'
import type { ApiKeyKind, CreatedApiKey, Service } from '@/types/api'
import { refOf, serviceApi, serviceKeys } from './api'
import { SecretReveal } from './SecretReveal'

export function CreateKeyDialog({ service, open, onOpenChange, defaultEnv }: { service: Service; open: boolean; onOpenChange: (o: boolean) => void; defaultEnv?: string }) {
  const browser = service.integration.language === 'react' || service.integration.language === 'javascript'
  const [envId, setEnvId] = useState(defaultEnv ?? service.environments[0]?.id ?? '')
  const [name, setName] = useState('')
  const [kind, setKind] = useState<ApiKeyKind>(browser ? 'public' : 'secret')
  const [origins, setOrigins] = useState('')
  const [created, setCreated] = useState<CreatedApiKey | null>(null)
  const qc = useQueryClient()
  const submit = useSubmit(() =>
    serviceApi.createKey(refOf(service), { environment_id: envId, name: name || undefined, kind, allowed_origins: origins.split(/[\s,]+/).filter(Boolean) }),
  )
  const close = (o: boolean) => {
    onOpenChange(o)
    if (!o) {
      setCreated(null)
      setName('')
    }
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        title={created ? 'API key created' : 'Create ingestion key'}
        description={created ? `${created.api_key.name} · ${created.api_key.environment}` : `Lets ${service.name} send telemetry. It cannot read data or call management APIs.`}
        footer={
          created ? (
            <Button variant="primary" onClick={() => close(false)}>
              I've copied the key
            </Button>
          ) : (
            <>
              <Button onClick={() => close(false)}>Cancel</Button>
              <Button
                variant="primary"
                loading={submit.busy}
                disabled={!envId}
                onClick={async () => {
                  const r = await submit.run()
                  if (r.ok) {
                    setCreated(r.value)
                    qc.invalidateQueries({ queryKey: serviceKeys.keys(service.id) })
                    qc.invalidateQueries({ queryKey: serviceKeys.projectKeys(service.project_id) })
                  }
                }}
              >
                Create key
              </Button>
            </>
          )
        }
      >
        {created ? (
          <SecretReveal secret={created.secret} />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Environment" htmlFor="key-env" error={submit.fields.environment_id}>
                <NativeSelect id="key-env" value={envId} onChange={(e) => setEnvId(e.target.value)}>
                  {service.environments.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Key type" htmlFor="key-kind">
                <NativeSelect id="key-kind" value={kind} onChange={(e) => setKind(e.target.value as ApiKeyKind)}>
                  <option value="secret">Secret (server-side)</option>
                  <option value="public">Public (browser / mobile)</option>
                </NativeSelect>
              </Field>
            </div>
            <Field label="Name" htmlFor="key-name" hint="Optional. Helps you recognise the key later.">
              <Input id="key-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={`${service.name} ${service.environments.find((e) => e.id === envId)?.name ?? ''}`} />
            </Field>
            {kind === 'public' && (
              <Field label="Allowed origins" htmlFor="key-origins" error={submit.fields.allowed_origins} hint="One per line. Requests from other origins are refused.">
                <Textarea id="key-origins" value={origins} onChange={(e) => setOrigins(e.target.value)} placeholder="https://app.example.com" rows={2} />
              </Field>
            )}
            {kind === 'public' && <Callout tone="info">Public keys are visible to anyone using your site. They can only submit telemetry and are rate limited.</Callout>}
            {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical">{submit.error}</Callout>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
