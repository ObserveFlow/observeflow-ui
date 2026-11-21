import { useCallback } from 'react'
import { useSearchParams } from 'react-router'

/** A string kept in the URL query. */
export function useUrlString(key: string, def = ''): [string, (v: string) => void] {
  const [params, setParams] = useSearchParams()
  const value = params.get(key) ?? def
  const set = useCallback(
    (v: string) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (v && v !== def) next.set(key, v)
          else next.delete(key)
          return next
        },
        { replace: true },
      ),
    [key, def, setParams],
  )
  return [value, set]
}

/** A comma-separated list kept in the URL query. */
export function useUrlList(key: string): [string[], (v: string[]) => void] {
  const [raw, set] = useUrlString(key)
  const value = raw ? raw.split(',').filter(Boolean) : []
  return [value, useCallback((v: string[]) => set(v.join(',')), [set])]
}
