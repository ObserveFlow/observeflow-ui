import { Navigate, Outlet, useLocation } from 'react-router'
import { PageSpinner } from '@/components/ui/spinner'
import { useAuth } from '@/features/auth/AuthProvider'
import { lastOrg, lastProject } from '../providers/WorkspaceContext'

/** Sends signed-out visitors to /login (or /setup on a fresh install). */
export function RequireAuth() {
  const { session, status, loading } = useAuth()
  const location = useLocation()
  if (loading) return <PageSpinner />
  if (status && !status.initialized) return <Navigate to="/setup" replace />
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  if (!session.user.email_verified && location.pathname !== '/verify-email') return <Navigate to="/verify-email" replace />
  return <Outlet />
}

/** Signed-in users do not need the sign-in pages. */
export function RedirectIfAuthed() {
  const { session, loading } = useAuth()
  if (loading) return <PageSpinner />
  if (session) return <Navigate to="/" replace />
  return <Outlet />
}

/** "/" picks the best place to land. */
export function RootRedirect() {
  const { session, status, loading } = useAuth()
  if (loading) return <PageSpinner />
  if (status && status.owner_signup_allowed && !status.initialized) return <Navigate to="/setup" replace />
  if (status && !status.initialized) return <Navigate to="/setup" replace />
  if (!session) return <Navigate to="/login" replace />
  if (!session.user.email_verified) return <Navigate to="/verify-email" replace />
  if (!session.memberships.length) return <Navigate to="/onboarding" replace />
  const remembered = lastOrg()
  const org = session.memberships.find((m) => m.organization.id === remembered)?.organization ?? session.memberships[0].organization
  const project = lastProject(org.id)
  return <Navigate to={project ? `/o/${org.id}/p/${project}/overview` : `/o/${org.id}`} replace />
}
