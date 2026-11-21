import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useProject } from '@/app/providers/WorkspaceContext'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { NativeSelect } from '@/components/ui/input'
import { Callout, PageHeader } from '@/components/ui/misc'
import { errorMessage } from '@/services/api/errors'
import { serviceApi, serviceKeys } from './api'
import { ApiKeyTable } from './ApiKeyTable'
import { CreateKeyDialog } from './CreateKeyDialog'

export default function ApiKeysPage() {
  const { project, services, can } = useProject()
  const keys = useQuery({ queryKey: serviceKeys.projectKeys(project.id), queryFn: () => serviceApi.projectKeys(project.organization_id, project.id) })
  const [picking, setPicking] = useState(false)
  const [serviceId, setServiceId] = useState('')
  const [creating, setCreating] = useState(false)
  const service = services.find((s) => s.id === serviceId)
  return (
    <>
      <PageHeader
        title="API Keys"
        description="Ingestion keys let a service send telemetry for one environment. They cannot read data or call management APIs. Only a hash is stored; the full key is shown once."
        actions={
          can('admin') && services.length > 0 && (
            <Button variant="primary" onClick={() => { setServiceId(services[0].id); setPicking(true) }}>
              <Plus /> Create key
            </Button>
          )
        }
      />
      {keys.isError && <Callout tone="critical" className="mb-4">{errorMessage(keys.error)}</Callout>}
      <Card>
        <ApiKeyTable keys={keys.data ?? []} loading={keys.isPending} services={services} canManage={can('admin')} showService projectId={project.id} />
      </Card>
      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent
          title="Create ingestion key"
          description="Keys belong to one service and one environment."
          footer={
            <>
              <Button onClick={() => setPicking(false)}>Cancel</Button>
              <Button variant="primary" disabled={!service} onClick={() => { setPicking(false); setCreating(true) }}>Continue</Button>
            </>
          }
        >
          <Field label="Service" htmlFor="key-service">
            <NativeSelect id="key-service" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </NativeSelect>
          </Field>
        </DialogContent>
      </Dialog>
      {service && <CreateKeyDialog key={service.id} service={service} open={creating} onOpenChange={setCreating} />}
    </>
  )
}
