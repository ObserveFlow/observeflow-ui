import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useWorkspace } from '@/app/providers/WorkspaceContext'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input, Textarea } from '@/components/ui/input'
import { useSubmit } from '@/features/auth/useSubmit'
import { useCreateProject } from './api'

export function CreateProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { org } = useWorkspace()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const create = useCreateProject(org.id)
  const submit = useSubmit(create.mutateAsync)
  const navigate = useNavigate()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="New project"
        description="A project is one product or application. It can contain services written in any language."
        footer={
          <>
            <Button onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button
              variant="primary"
              loading={submit.busy}
              onClick={async () => {
                const r = await submit.run({ name, description })
                if (r.ok) {
                  onOpenChange(false)
                  setName('')
                  setDescription('')
                  navigate(`/o/${org.id}/p/${r.value.id}/services?new=1`)
                }
              }}
            >
              Create project
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Name" htmlFor="project-name" error={submit.fields.name ?? (Object.keys(submit.fields).length ? undefined : submit.error ?? undefined)}>
            <Input id="project-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Platform" autoFocus />
          </Field>
          <Field label="Description" htmlFor="project-desc" hint="Optional.">
            <Textarea id="project-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  )
}
