import { useState, type ReactNode } from 'react'
import { Button } from './button'
import { Dialog, DialogContent } from './dialog'

/** A confirmation dialog for destructive actions. Children render the trigger. */
export function ConfirmButton({
  title,
  description,
  confirmLabel = 'Confirm',
  onConfirm,
  children,
  danger = true,
}: {
  title: string
  description: ReactNode
  confirmLabel?: string
  onConfirm: () => Promise<unknown> | void
  children: (open: () => void) => ReactNode
  danger?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <>
      {children(() => setOpen(true))}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={title}
          footer={
            <>
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button
                variant={danger ? 'danger' : 'primary'}
                loading={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await onConfirm()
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
        </DialogContent>
      </Dialog>
    </>
  )
}
