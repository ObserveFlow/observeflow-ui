/** A tiny inline bar trend; the accessible label carries the numbers. */
export function Sparkline({ values, className, label }: { values: number[]; className?: string; label: string }) {
  const max = Math.max(1, ...values)
  const w = 96
  const h = 24
  const bw = w / values.length
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className={className} role="img" aria-label={label}>
      <title>{label}</title>
      {values.map((v, i) => {
        const bh = v ? Math.max(2, (v / max) * h) : 1
        return <rect key={i} x={i * bw + 0.5} y={h - bh} width={Math.max(1, bw - 1.5)} height={bh} rx={1} fill={v ? 'var(--series-1)' : 'var(--grid)'} />
      })}
    </svg>
  )
}
