import { Menu } from 'lucide-react'
import { Dialog as D } from 'radix-ui'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation, useParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/misc'
import { PageSpinner } from '@/components/ui/spinner'
import { Logo } from '@/components/navigation/Logo'
import { Sidebar } from '@/components/navigation/Sidebar'
import { useAuth } from '@/features/auth/AuthProvider'
import { useOrganization } from '@/features/organizations/api'
import { useProjects } from '@/features/projects/api'
import { useServices } from '@/features/services/api'
import { lastProject, rememberProject, roleAtLeast, WorkspaceContext, type Workspace } from '../providers/WorkspaceContext'

/** Everything under /o/:orgId: checks membership and provides the workspace. */
export function AppLayout() {
  const { orgId, projectId } = useParams()
  const { session } = useAuth()
  const location = useLocation()
  const [navOpen, setNavOpen] = useState(false)
  const checked = useRef(new Set<string>())
  const membership = session?.memberships.find((m) => m.organization.id === orgId)
  const org = useOrganization(membership ? orgId : undefined)
  const projects = useProjects(membership ? orgId : undefined)
  const projectList = projects.data ?? []
  const fallbackId = lastProject(orgId ?? '')
  const project = projectList.find((p) => p.id === projectId) ?? (projectId ? undefined : projectList.find((p) => p.id === fallbackId) ?? projectList[0]) ?? null
  const services = useServices(project?.organization_id, project?.id)

  useEffect(() => {
    if (orgId && project && projectId === project.id) rememberProject(orgId, project.id)
  }, [orgId, project, projectId])
  useEffect(() => setNavOpen(false), [location.pathname])
  // The cached project list may predate a project created elsewhere: refetch once before giving up on it.
  const missing = !!projectId && !projects.isPending && !project
  useEffect(() => {
    if (missing && projectId && !checked.current.has(projectId)) {
      checked.current.add(projectId)
      void projects.refetch()
    }
  }, [missing, projectId, projects])

  const ws = useMemo<Workspace | null>(() => {
    if (!membership) return null
    const o = org.data ?? membership.organization
    return {
      org: o,
      role: membership.role,
      projects: projectList,
      project,
      services: services.data ?? [],
      can: (min) => roleAtLeast(membership.role, min),
      p: (path = '') => (project ? `/o/${o.id}/p/${project.id}/${path}` : `/o/${o.id}/projects`),
      o: (path = '') => `/o/${o.id}/${path}`,
    }
  }, [membership, org.data, projectList, project, services.data])

  if (!membership) {
    return (
      <div className="flex h-full items-center justify-center">
        <EmptyState title="Organization not found" action={<Button asChild><a href="/">Go to your workspace</a></Button>}>
          It does not exist or you are not a member of it.
        </EmptyState>
      </div>
    )
  }
  if (projects.isPending || !ws) return <PageSpinner label="Loading workspace" />
  if (projectId && !project) {
    if (!checked.current.has(projectId) || projects.isFetching) return <PageSpinner label="Loading workspace" />
    return <Navigate to={`/o/${orgId}/projects`} replace />
  }

  return (
    <WorkspaceContext.Provider value={ws}>
      <div className="flex h-full">
        <aside className="hidden w-60 shrink-0 border-r border-border lg:block">
          <Sidebar />
        </aside>
        <D.Root open={navOpen} onOpenChange={setNavOpen}>
          <D.Portal>
            <D.Overlay className="fixed inset-0 z-40 bg-black/40 lg:hidden" />
            <D.Content className="fixed inset-y-0 left-0 z-50 w-64 border-r border-border shadow-xl lg:hidden" aria-describedby={undefined}>
              <D.Title className="sr-only">Navigation</D.Title>
              <Sidebar onNavigate={() => setNavOpen(false)} />
            </D.Content>
          </D.Portal>
        </D.Root>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 items-center gap-2 border-b border-border bg-surface px-4 lg:hidden">
            <Button variant="ghost" size="icon" onClick={() => setNavOpen(true)} aria-label="Open navigation">
              <Menu />
            </Button>
            <Logo className="text-[15px]" />
          </header>
          <main className="min-w-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
              <Suspense fallback={<PageSpinner />}>
                <Outlet />
              </Suspense>
            </div>
          </main>
        </div>
      </div>
    </WorkspaceContext.Provider>
  )
}
