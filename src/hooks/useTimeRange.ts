import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { DEFAULT_PRESET, resolveRange, type RangePreset, type TimeRange } from '@/lib/time-range'

/** Time range kept in the URL (?range=24h or ?range=custom&from=..&to=..). */
export function useTimeRange(): [TimeRange, (preset: RangePreset, from?: number, to?: number) => void] {
  const [params, setParams] = useSearchParams()
  const preset = (params.get('range') as RangePreset) || DEFAULT_PRESET
  const from = Number(params.get('from')) || undefined
  const to = Number(params.get('to')) || undefined
  // Re-resolved once a minute through the rounding in resolveRange.
  const minute = Math.floor(Date.now() / 60_000)
  const range = useMemo(() => resolveRange(preset, from, to), [preset, from, to, minute])
  const set = useCallback(
    (p: RangePreset, f?: number, t?: number) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.set('range', p)
          if (p === 'custom' && f && t) {
            next.set('from', String(Math.round(f)))
            next.set('to', String(Math.round(t)))
          } else {
            next.delete('from')
            next.delete('to')
          }
          next.delete('cursor')
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )
  return [range, set]
}
