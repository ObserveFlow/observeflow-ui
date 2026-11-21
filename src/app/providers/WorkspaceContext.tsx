import { createContext, useContext } from 'react'
import type { Organization, Project, Role, Service } from '@/types/api'

export interface Workspace {
  org: Organization
  role: Role
  projects: Project[]
  project: Project | null
  services: Service[]
  /** True when the user's role is at least `min`. */
  can: (min: Role) => boolean
  /** Path inside the current project, e.g. p('errors'). */
  p: (path?: string) => string
  /** Path inside the current organization, e.g. o('members'). */
  o: (path?: string) => string
}

export const WorkspaceContext = createContext<Workspace | null>(null)

export function useWorkspace(): Workspace {
  const w = useContext(WorkspaceContext)
  if (!w) throw new Error('useWorkspace outside an organization route')
  return w
}

/** The current project; pages under /p/:projectId can rely on it. */
export function useProject(): Workspace & { project: Project } {
  const w = useWorkspace()
  if (!w.project) throw new Error('useProject outside a project route')
  return w as Workspace & { project: Project }
}

const ROLE_RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 }
export const roleAtLeast = (role: Role, min: Role) => ROLE_RANK[role] >= ROLE_RANK[min]

const LAST_PROJECT = 'of.lastProject.'
export function rememberProject(orgId: string, projectId: string) {
  try {
    localStorage.setItem(LAST_PROJECT + orgId, projectId)
    localStorage.setItem('of.lastOrg', orgId)
  } catch {
    // ignore
  }
}
export function lastProject(orgId: string): string | null {
  try {
    return localStorage.getItem(LAST_PROJECT + orgId)
  } catch {
    return null
  }
}
export function lastOrg(): string | null {
  try {
    return localStorage.getItem('of.lastOrg')
  } catch {
    return null
  }
}
