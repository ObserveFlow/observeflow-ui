import { useState, type ReactNode } from 'react'
import { Button } from './button'
import { Dialog, DialogContent } from './dialog'
import { Input } from './input'

/**
 * A confirmation dialog for destructive actions. Children render the trigger.
 * With typeToConfirm, the user must type that text (a slug) first, as the API
 * requires for deleting organizations and projects.
 */
export function ConfirmButton({
  title,
  description,
  confirmLabel = 'Confirm',
  onConfirm,
  children,
  danger = true,
  typeToConfirm,
}: {
  title: string
  description: ReactNode
  confirmLabel?: string
  onConfirm: (typed: string) => Promise<unknown> | void
  children: (open: () => void) => ReactNode
  danger?: boolean
  typeToConfirm?: string
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [typed, setTyped] = useState('')
  const blocked = typeToConfirm !== undefined && typed !== typeToConfirm
  return (
    <>
      {children(() => {
        setTyped('')
        setOpen(true)
      })}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={title}
          footer={
            <>
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button
                variant={danger ? 'danger' : 'primary'}
                loading={busy}
                disabled={blocked}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await onConfirm(typed)
                    setOpen(false)
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                {confirmLabel}
              </Button>
            </>
          }
        >
          <div className="text-[13px] text-fg-secondary">{description}</div>
          {typeToConfirm !== undefined && (
            <label className="mt-4 block text-[13px]">
              Type <code className="rounded bg-surface-2 px-1 font-mono text-xs">{typeToConfirm}</code> to confirm
              <Input className="mt-1.5" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus aria-label={`Type ${typeToConfirm} to confirm`} />
            </label>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
