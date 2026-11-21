import { isRouteErrorResponse, Link, useRouteError } from 'react-router'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/misc'
import { TriangleAlert, Compass } from 'lucide-react'

export function RouteError() {
  const err = useRouteError()
  const message = isRouteErrorResponse(err) ? `${err.status} ${err.statusText}` : err instanceof Error ? err.message : 'Unknown error'
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <EmptyState icon={<TriangleAlert />} title="Something went wrong" action={<Button onClick={() => window.location.assign('/')}>Reload</Button>}>
        <span className="font-mono text-xs">{message}</span>
      </EmptyState>
    </div>
  )
}

export function NotFound() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <EmptyState icon={<Compass />} title="Page not found" action={<Button asChild><Link to="/">Go home</Link></Button>}>
        The page you are looking for does not exist.
      </EmptyState>
    </div>
  )
}
