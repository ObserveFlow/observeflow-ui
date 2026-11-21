import { ShieldAlert } from 'lucide-react'
import { CopyButton } from '@/components/ui/misc'

/** Shows a freshly created secret. The server never returns it again. */
export function SecretReveal({ secret }: { secret: string }) {
  return (
    <div className="rounded-md border border-warning bg-warning-soft p-3">
      <p className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-warning-text">
        <ShieldAlert className="size-4" /> Copy this key now. You won't be able to see it again.
      </p>
      <div className="flex items-center gap-2 rounded border border-border bg-surface px-2.5 py-1.5">
        <code className="flex-1 font-mono text-[12.5px] break-all">{secret}</code>
        <CopyButton value={secret} label="Copy key" />
      </div>
    </div>
  )
}
