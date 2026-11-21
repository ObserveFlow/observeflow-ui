import { lazy, Suspense, type ComponentType } from 'react'
import { createBrowserRouter, Navigate, useParams } from 'react-router'
import { PageSpinner } from '@/components/ui/spinner'
import { useWorkspace } from '../providers/WorkspaceContext'
import { AppLayout } from '../layouts/AppLayout'
import { AuthLayout } from '../layouts/AuthLayout'
import { NotFound, RouteError } from './RouteError'
import { RedirectIfAuthed, RequireAuth, RootRedirect } from './guards'

// Pages are split into their own chunks.
function page(load: () => Promise<{ default: ComponentType }>) {
  const C = lazy(load)
  return (
    <Suspense fallback={<PageSpinner />}>
      <C />
    </Suspense>
  )
}

function OrgIndex() {
  const { project, org } = useWorkspace()
  return <Navigate to={project ? `/o/${org.id}/p/${project.id}/overview` : `/o/${org.id}/projects`} replace />
}

function ProjectIndex() {
  const { orgId, projectId } = useParams()
  return <Navigate to={`/o/${orgId}/p/${projectId}/overview`} replace />
}

export const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <RootRedirect /> },
      {
        element: <AuthLayout />,
        children: [
          { path: '/setup', element: page(() => import('@/features/auth/SetupPage')) },
          {
            element: <RedirectIfAuthed />,
            children: [
              { path: '/login', element: page(() => import('@/features/auth/LoginPage')) },
              { path: '/signup', element: page(() => import('@/features/auth/SignupPage')) },
              { path: '/forgot-password', element: page(() => import('@/features/auth/ForgotPasswordPage')) },
            ],
          },
          { path: '/reset-password', element: page(() => import('@/features/auth/ResetPasswordPage')) },
          { path: '/verify-email', element: page(() => import('@/features/auth/VerifyEmailPage')) },
          { path: '/accept-invite', element: page(() => import('@/features/auth/AcceptInvitePage')) },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          { path: '/onboarding', element: page(() => import('@/features/onboarding/OnboardingPage')) },
          {
            path: '/o/:orgId',
            element: <AppLayout />,
            children: [
              { index: true, element: <OrgIndex /> },
              { path: 'projects', element: page(() => import('@/features/projects/ProjectsPage')) },
              { path: 'members', element: page(() => import('@/features/organizations/MembersPage')) },
              { path: 'settings', element: page(() => import('@/features/settings/SettingsPage')) },
              { path: 'profile', element: page(() => import('@/features/settings/ProfilePage')) },
              {
                path: 'p/:projectId',
                children: [
                  { index: true, element: <ProjectIndex /> },
                  { path: 'overview', element: page(() => import('@/features/overview/OverviewPage')) },
                  { path: 'errors', element: page(() => import('@/features/errors/ErrorsPage')) },
                  { path: 'errors/:issueId', element: page(() => import('@/features/errors/ErrorDetailPage')) },
                  { path: 'logs', element: page(() => import('@/features/logs/LogsPage')) },
                  { path: 'traces', element: page(() => import('@/features/traces/TracesPage')) },
                  { path: 'traces/:traceId', element: page(() => import('@/features/traces/TraceDetailPage')) },
                  { path: 'metrics', element: page(() => import('@/features/metrics/MetricsPage')) },
                  { path: 'alerts', element: page(() => import('@/features/alerts/AlertsPage')) },
                  { path: 'services', element: page(() => import('@/features/services/ServicesPage')) },
                  { path: 'services/:serviceId', element: page(() => import('@/features/services/ServiceDetailPage')) },
                  { path: 'api-keys', element: page(() => import('@/features/services/ApiKeysPage')) },
                ],
              },
              { path: '*', element: <NotFound /> },
            ],
          },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
])
