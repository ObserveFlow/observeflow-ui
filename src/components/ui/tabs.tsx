import { Tabs as T } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const Tabs = T.Root
export const TabsContent = T.Content

export function TabsList({ children, className }: { children: ReactNode; className?: string }) {
  return <T.List className={cn('flex gap-1 border-b border-border', className)}>{children}</T.List>
}

export function TabsTrigger({ value, children }: { value: string; children: ReactNode }) {
  return (
    <T.Trigger
      value={value}
      className="-mb-px cursor-pointer border-b-2 border-transparent px-3 py-2 text-sm font-medium text-fg-muted transition-colors hover:text-fg data-[state=active]:border-primary data-[state=active]:text-fg"
    >
      {children}
    </T.Trigger>
  )
}
