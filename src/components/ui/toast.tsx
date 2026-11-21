import { CircleCheck, TriangleAlert, X } from 'lucide-react'
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface ToastItem {
  id: number
  tone: 'success' | 'error'
  message: string
}

const Ctx = createContext<{ success: (m: string) => void; error: (m: string) => void } | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const push = useCallback((tone: ToastItem['tone'], message: string) => {
    const id = Date.now() + Math.random()
    setItems((xs) => [...xs.slice(-3), { id, tone, message }])
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 3500)
  }, [])
  const api = useMemo(() => ({ success: (m: string) => push('success', m), error: (m: string) => push('error', m) }), [push])
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-80 flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cn('pointer-events-auto flex items-start gap-2 rounded-md border border-border bg-surface px-3 py-2.5 text-[13px] shadow-lg')}>
            {t.tone === 'success' ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-good-text" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-critical-text" />}
            <p className="flex-1">{t.message}</p>
            <button className="cursor-pointer text-fg-muted hover:text-fg" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))} aria-label="Dismiss">
              <X className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}

export function useToast() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useToast outside ToastProvider')
  return c
}
