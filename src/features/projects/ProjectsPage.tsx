import { useQueryClient } from '@tanstack/react-query'
import { FolderKanban, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useWorkspace } from '@/app/providers/WorkspaceContext'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ConfirmButton } from '@/components/ui/confirm'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from '@/components/ui/dropdown'
import { Field } from '@/components/ui/field'
import { Input, Textarea } from '@/components/ui/input'
import { Callout, EmptyState, PageHeader } from '@/components/ui/misc'
import { useToast } from '@/components/ui/toast'
import { useSubmit } from '@/features/auth/useSubmit'
import { formatDate } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import type { Project } from '@/types/api'
import { projectApi, projectKeys } from './api'
import { CreateProjectDialog } from './CreateProjectDialog'

export default function ProjectsPage() {
  const { org, projects, can } = useWorkspace()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Project | null>(null)
  const qc = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()
  return (
    <>
      <PageHeader
        title="Projects"
        description={`Products and applications monitored in ${org.name}.`}
        actions={can('admin') && <Button variant="primary" onClick={() => setCreating(true)}><Plus /> New project</Button>}
      />
      {projects.length === 0 ? (
        <Card>
          <EmptyState icon={<FolderKanban />} title="No projects yet" action={can('admin') && <Button variant="primary" onClick={() => setCreating(true)}><Plus /> Create a project</Button>}>
            {can('admin') ? 'Create a project, then add its services.' : 'Ask an administrator to create a project.'}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => (
            <Card key={p.id} className="group relative flex flex-col p-4 transition-colors hover:border-border-strong">
              <div className="flex items-start justify-between gap-2">
                <Link to={`/o/${org.id}/p/${p.id}/overview`} className="min-w-0 after:absolute after:inset-0">
                  <h2 className="truncate text-[15px] font-semibold">{p.name}</h2>
                </Link>
                {can('admin') && (
                  <ConfirmButton
                    typeToConfirm={p.slug}
                    title={`Delete ${p.name}?`}
                    description="All its services, environments, API keys and alert rules are deleted. Services still using its keys stop reporting. This cannot be undone."
                    confirmLabel="Delete project"
                    onConfirm={async (typed) => {
                      try {
                        await projectApi.remove(org.id, p.id, typed)
                        await qc.invalidateQueries({ queryKey: projectKeys.list(org.id) })
                        toast.success(`${p.name} deleted`)
                      } catch (e) {
                        toast.error(errorMessage(e))
                      }
                    }}
                  >
                    {(open) => (
                      <Dropdown>
                        <DropdownTrigger asChild>
                          <Button variant="ghost" size="icon-sm" className="relative z-10" aria-label={`Actions for ${p.name}`}><MoreHorizontal /></Button>
                        </DropdownTrigger>
                        <DropdownContent>
                          <DropdownItem onSelect={() => setEditing(p)}><Pencil /> Edit</DropdownItem>
                          <DropdownItem onSelect={() => navigate(`/o/${org.id}/p/${p.id}/services`)}><FolderKanban /> Manage services</DropdownItem>
                          <DropdownItem danger onSelect={open}><Trash2 /> Delete</DropdownItem>
                        </DropdownContent>
                      </Dropdown>
                    )}
                  </ConfirmButton>
                )}
              </div>
              <p className="mt-1 line-clamp-2 min-h-[2.5em] text-[13px] text-fg-muted">{p.description || 'No description'}</p>
              <p className="mt-3 text-xs text-fg-muted">
                {p.service_count} service{p.service_count === 1 ? '' : 's'} · created {formatDate(p.created_at)}
              </p>
            </Card>
          ))}
        </div>
      )}
      <CreateProjectDialog open={creating} onOpenChange={setCreating} />
      {editing && <EditProjectDialog project={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function EditProjectDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(project.name)
  const [description, setDescription] = useState(project.description)
  const submit = useSubmit(() => projectApi.update(project.organization_id, project.id, { name, description }))
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Edit project"
        footer={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={submit.busy} onClick={async () => { if ((await submit.run()).ok) { await qc.invalidateQueries({ queryKey: projectKeys.list(project.organization_id) }); onClose() } }}>Save</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Name" htmlFor="ep-name" error={submit.fields.name}>
            <Input id="ep-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Description" htmlFor="ep-desc">
            <Textarea id="ep-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
          </Field>
          {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical">{submit.error}</Callout>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
