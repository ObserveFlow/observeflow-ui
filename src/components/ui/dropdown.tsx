import { DropdownMenu as M } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const Dropdown = M.Root
export const DropdownTrigger = M.Trigger

export function DropdownContent({ children, align = 'end', className }: { children: ReactNode; align?: 'start' | 'end' | 'center'; className?: string }) {
  return (
    <M.Portal>
      <M.Content
        align={align}
        sideOffset={4}
        className={cn('z-50 min-w-44 rounded-md border border-border bg-surface p-1 text-sm shadow-lg', className)}
      >
        {children}
      </M.Content>
    </M.Portal>
  )
}

export function DropdownItem({ children, onSelect, danger, disabled }: { children: ReactNode; onSelect?: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <M.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        'flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-surface-2 [&_svg]:size-4 [&_svg]:text-fg-muted',
        danger && 'text-critical-text [&_svg]:text-critical-text',
      )}
    >
      {children}
    </M.Item>
  )
}

export function DropdownLabel({ children }: { children: ReactNode }) {
  return <M.Label className="px-2 pt-1.5 pb-1 text-xs font-medium text-fg-muted">{children}</M.Label>
}

export function DropdownSeparator() {
  return <M.Separator className="my-1 h-px bg-border" />
}

export const DropdownCheckboxItem = ({ children, checked, onCheckedChange }: { children: ReactNode; checked: boolean; onCheckedChange: (v: boolean) => void }) => (
  <M.CheckboxItem
    checked={checked}
    onCheckedChange={onCheckedChange}
    onSelect={(e) => e.preventDefault()}
    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 outline-none select-none data-[highlighted]:bg-surface-2"
  >
    <span className={cn('flex size-4 items-center justify-center rounded border border-border-strong', checked && 'border-primary bg-primary text-white')}>
      <M.ItemIndicator>
        <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M2.5 6.5l2.2 2.2 4.8-5" />
        </svg>
      </M.ItemIndicator>
    </span>
    {children}
  </M.CheckboxItem>
)
