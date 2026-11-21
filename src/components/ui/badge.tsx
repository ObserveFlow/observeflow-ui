import { cva, type VariantProps } from 'class-variance-authority'
import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

const badgeVariants = cva('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap [&_svg]:size-3', {
  variants: {
    tone: {
      neutral: 'bg-surface-2 text-fg-secondary',
      info: 'bg-info-soft text-info-text',
      good: 'bg-good-soft text-good-text',
      warning: 'bg-warning-soft text-warning-text',
      serious: 'bg-serious-soft text-serious-text',
      critical: 'bg-critical-soft text-critical-text',
      outline: 'border border-border text-fg-secondary',
    },
  },
  defaultVariants: { tone: 'neutral' },
})

export function Badge({ className, tone, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />
}
