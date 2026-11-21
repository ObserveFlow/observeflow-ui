import { Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDebounced } from '@/hooks/useDebounced'
import { cn } from '@/lib/utils'

/** Search box that reports changes after a short pause. */
export function SearchInput({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  const [text, setText] = useState(value)
  const debounced = useDebounced(text, 350)
  useEffect(() => setText(value), [value])
  useEffect(() => {
    if (debounced !== value) onChange(debounced)
  }, [debounced])
  return (
    <div className={cn('relative min-w-48 flex-1', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-muted" />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onChange(text)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-8 w-full rounded-md border border-border-strong bg-surface pr-7 pl-8 text-sm placeholder:text-fg-muted focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {text && (
        <button className="absolute top-1/2 right-1.5 -translate-y-1/2 cursor-pointer rounded p-0.5 text-fg-muted hover:text-fg" onClick={() => { setText(''); onChange('') }} aria-label="Clear search">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  )
}
