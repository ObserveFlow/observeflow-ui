import { CopyButton } from '@/components/ui/misc'

/** Pretty-printed JSON with light syntax colouring. */
export function JsonView({ value }: { value: unknown }) {
  const text = JSON.stringify(value, null, 2)
  const parts = text.split(/("(?:\\.|[^"\\])*"(?:\s*:)?|\b-?\d+(?:\.\d+)?(?:e[+-]?\d+)?\b|\btrue\b|\bfalse\b|\bnull\b)/g)
  return (
    <div className="relative rounded-md border border-border bg-surface-2">
      <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed">
        {parts.map((p, i) => {
          if (!p) return null
          if (/^".*":$/.test(p.replace(/\s/g, ''))) return <span key={i} className="text-info-text">{p}</span>
          if (p.startsWith('"')) return <span key={i} className="text-good-text">{p}</span>
          if (/^(true|false|null)$/.test(p)) return <span key={i} className="text-serious-text">{p}</span>
          if (/^-?\d/.test(p)) return <span key={i} className="text-warning-text">{p}</span>
          return <span key={i}>{p}</span>
        })}
      </pre>
      <CopyButton value={text} label="Copy JSON" className="absolute top-1.5 right-1.5 bg-surface-2" />
    </div>
  )
}
