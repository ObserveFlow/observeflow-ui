import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useProject } from '@/app/providers/WorkspaceContext'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Callout } from '@/components/ui/misc'
import { useSubmit } from '@/features/auth/useSubmit'
import { projectKeys } from '@/features/projects/api'
import { serviceApi, serviceKeys } from './api'
import { emptyService, ServiceFields } from './ServiceForm'

export function CreateServiceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { project, org, p } = useProject()
  const [value, setValue] = useState(emptyService)
  const qc = useQueryClient()
  const navigate = useNavigate()
  const submit = useSubmit((v: typeof value) => serviceApi.create(project.organization_id, project.id, v))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Add a service"
        description={`A service is one independently deployed part of ${project.name}.`}
        footer={
          <>
            <Button onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button
              variant="primary"
              loading={submit.busy}
              disabled={!value.name || !value.environments.length}
              onClick={async () => {
                const r = await submit.run(value)
                if (r.ok) {
                  qc.invalidateQueries({ queryKey: serviceKeys.list(project.id) })
                  qc.invalidateQueries({ queryKey: projectKeys.list(org.id) })
                  onOpenChange(false)
                  setValue(emptyService())
                  navigate(p(`services/${r.value.id}?setup=1`))
                }
              }}
            >
              Add service
            </Button>
          </>
        }
      >
        <ServiceFields value={value} onChange={setValue} errors={submit.fields} />
        {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical" className="mt-4">{submit.error}</Callout>}
      </DialogContent>
    </Dialog>
  )
}
