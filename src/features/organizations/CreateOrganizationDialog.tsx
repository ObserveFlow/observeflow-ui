import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useSubmit } from '@/features/auth/useSubmit'
import { useCreateOrganization } from './api'

export function CreateOrganizationDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = useState('')
  const create = useCreateOrganization()
  const submit = useSubmit(create.mutateAsync)
  const navigate = useNavigate()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="New organization"
        description="Organizations are separate tenants with their own members, projects and keys."
        footer={
          <>
            <Button onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button
              variant="primary"
              loading={submit.busy}
              onClick={async () => {
                const r = await submit.run(name)
                if (r.ok) {
                  onOpenChange(false)
                  setName('')
                  navigate(`/o/${r.value.id}/projects`)
                }
              }}
            >
              Create organization
            </Button>
          </>
        }
      >
        <Field label="Name" htmlFor="org-name" error={submit.fields.name ?? submit.error ?? undefined}>
          <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Corp" autoFocus />
        </Field>
      </DialogContent>
    </Dialog>
  )
}
