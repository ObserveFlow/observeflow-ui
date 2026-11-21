export type RangePreset = '15m' | '1h' | '24h' | '7d' | 'custom'

export interface TimeRange {
  preset: RangePreset
  from: number
  to: number
}

export const PRESETS: Array<{ value: Exclude<RangePreset, 'custom'>; label: string; ms: number }> = [
  { value: '15m', label: 'Last 15 minutes', ms: 15 * 60_000 },
  { value: '1h', label: 'Last 1 hour', ms: 60 * 60_000 },
  { value: '24h', label: 'Last 24 hours', ms: 24 * 60 * 60_000 },
  { value: '7d', label: 'Last 7 days', ms: 7 * 24 * 60 * 60_000 },
]

export const DEFAULT_PRESET: RangePreset = '24h'

/**
 * Resolves a preset to absolute times. Presets are rounded to the minute so
 * that queries made within the same minute share a cache key.
 */
export function resolveRange(preset: RangePreset, from?: number, to?: number, now = Date.now()): TimeRange {
  if (preset === 'custom' && from && to && from < to) return { preset, from, to }
  const p = PRESETS.find((x) => x.value === preset) ?? PRESETS[2]
  const end = Math.ceil(now / 60_000) * 60_000
  return { preset: p.value, from: end - p.ms, to: end }
}

export function rangeLabel(r: TimeRange): string {
  if (r.preset !== 'custom') return PRESETS.find((p) => p.value === r.preset)!.label
  const f = (t: number) =>
    new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  return `${f(r.from)} – ${f(r.to)}`
}

/** A bucket size that gives roughly `target` buckets across the range. */
export function bucketFor(from: number, to: number, target = 60): number {
  const steps = [10_000, 30_000, 60_000, 300_000, 600_000, 900_000, 1_800_000, 3_600_000, 10_800_000, 21_600_000, 43_200_000, 86_400_000]
  const raw = (to - from) / target
  return steps.find((s) => s >= raw) ?? steps[steps.length - 1]
}
