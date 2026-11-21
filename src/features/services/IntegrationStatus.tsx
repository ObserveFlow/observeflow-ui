import { CircleCheck, CircleDashed, TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { timeAgo } from '@/lib/format'

/** Connected = telemetry in the last hour. */
export function IntegrationStatus({ lastSeen }: { lastSeen: string | null }) {
  if (!lastSeen)
    return (
      <Badge tone="neutral">
        <CircleDashed /> Waiting for first event
      </Badge>
    )
  if (Date.now() - Date.parse(lastSeen) < 3_600_000)
    return (
      <Badge tone="good" title={`Last event ${timeAgo(lastSeen)}`}>
        <CircleCheck /> Connected
      </Badge>
    )
  return (
    <Badge tone="warning">
      <TriangleAlert /> Silent since {timeAgo(lastSeen)}
    </Badge>
  )
}
