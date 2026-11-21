import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownCheckboxItem, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from '@/components/ui/dropdown'
import { cn } from '@/lib/utils'

export function MultiSelect({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string
  options: Array<{ value: string; label: string }>
  value: string[]
  onChange: (v: string[]) => void
  className?: string
}) {
  const summary = value.length === 0 ? 'All' : value.length === 1 ? (options.find((o) => o.value === value[0])?.label ?? value[0]) : `${value.length} selected`
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button className={cn('max-w-60', className)} aria-label={`${label}: ${summary}`}>
          <span className="text-fg-muted">{label}:</span>
          <span className={cn('truncate', value.length && 'text-fg')}>{summary}</span>
          <ChevronDown className="text-fg-muted" />
        </Button>
      </DropdownTrigger>
      <DropdownContent align="start" className="max-h-80 overflow-y-auto">
        {options.length === 0 && <p className="px-2 py-1.5 text-xs text-fg-muted">No options</p>}
        {options.map((o) => (
          <DropdownCheckboxItem key={o.value} checked={value.includes(o.value)} onCheckedChange={(c) => onChange(c ? [...value, o.value] : value.filter((v) => v !== o.value))}>
            {o.label}
          </DropdownCheckboxItem>
        ))}
        {value.length > 0 && (
          <>
            <DropdownSeparator />
            <DropdownItem onSelect={() => onChange([])}>Clear selection</DropdownItem>
          </>
        )}
      </DropdownContent>
    </Dropdown>
  )
}
