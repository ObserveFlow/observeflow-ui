import { Building2, Check, ChevronsUpDown, FolderKanban, Plus, Settings2 } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useState } from 'react'
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from '@/components/ui/dropdown'
import { useWorkspace } from '@/app/providers/WorkspaceContext'
import { useAuth } from '@/features/auth/AuthProvider'
import { CreateOrganizationDialog } from '@/features/organizations/CreateOrganizationDialog'
import { CreateProjectDialog } from '@/features/projects/CreateProjectDialog'
import { cn } from '@/lib/utils'

function Trigger({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <DropdownTrigger className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-surface-2 data-[state=open]:bg-surface-2">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-fg-muted [&_svg]:size-4">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] leading-tight text-fg-muted">{label}</span>
        <span className="block truncate text-[13px] leading-tight font-medium">{value}</span>
      </span>
      <ChevronsUpDown className="size-3.5 shrink-0 text-fg-muted" />
    </DropdownTrigger>
  )
}

export function OrgSwitcher() {
  const { org, o } = useWorkspace()
  const { session } = useAuth()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  return (
    <>
      <Dropdown>
        <Trigger icon={<Building2 />} label="Organization" value={org.name} />
        <DropdownContent align="start" className="w-60">
          <DropdownLabel>Organizations</DropdownLabel>
          {session?.memberships.map((m) => (
            <DropdownItem key={m.organization.id} onSelect={() => navigate(`/o/${m.organization.id}`)}>
              <Check className={cn(m.organization.id !== org.id && 'invisible')} />
              <span className="flex-1 truncate">{m.organization.name}</span>
              <span className="text-xs text-fg-muted capitalize">{m.role}</span>
            </DropdownItem>
          ))}
          <DropdownSeparator />
          <DropdownItem onSelect={() => navigate(o('settings'))}>
            <Settings2 /> Organization settings
          </DropdownItem>
          <DropdownItem onSelect={() => setCreating(true)}>
            <Plus /> New organization
          </DropdownItem>
        </DropdownContent>
      </Dropdown>
      <CreateOrganizationDialog open={creating} onOpenChange={setCreating} />
    </>
  )
}

export function ProjectSwitcher() {
  const { org, projects, project, can, o } = useWorkspace()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  return (
    <>
      <Dropdown>
        <Trigger icon={<FolderKanban />} label="Project" value={project?.name ?? 'No project'} />
        <DropdownContent align="start" className="w-60">
          <DropdownLabel>Projects in {org.name}</DropdownLabel>
          {projects.length === 0 && <p className="px-2 py-1.5 text-xs text-fg-muted">No projects yet</p>}
          {projects.map((p) => (
            <DropdownItem key={p.id} onSelect={() => navigate(`/o/${org.id}/p/${p.id}/overview`)}>
              <Check className={cn(p.id !== project?.id && 'invisible')} />
              <span className="flex-1 truncate">{p.name}</span>
              <span className="text-xs text-fg-muted">{p.service_count} svc</span>
            </DropdownItem>
          ))}
          <DropdownSeparator />
          <DropdownItem onSelect={() => navigate(o('projects'))}>
            <FolderKanban /> All projects
          </DropdownItem>
          {can('admin') && (
            <DropdownItem onSelect={() => setCreating(true)}>
              <Plus /> New project
            </DropdownItem>
          )}
        </DropdownContent>
      </Dropdown>
      <CreateProjectDialog open={creating} onOpenChange={setCreating} />
    </>
  )
}
