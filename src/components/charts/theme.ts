import { useEffect, useState } from 'react'

/** Reads a CSS custom property from :root. */
export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

/** Categorical slot colour (1-based slots, fixed order, never cycled per chart). */
export function seriesColor(slot: number): string {
  return cssVar(`--series-${((slot - 1) % 8) + 1}`)
}

export const SEVERITY_COLOR_VAR: Record<string, string> = {
  debug: '--axis',
  info: '--series-1',
  warn: '--warning',
  error: '--critical',
  fatal: '--serious',
}

/** Re-renders when the light/dark theme changes, so charts can re-read tokens. */
export function useThemeVersion(): number {
  const [v, setV] = useState(0)
  useEffect(() => {
    const bump = () => setV((x) => x + 1)
    const mo = new MutationObserver(bump)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', bump)
    return () => {
      mo.disconnect()
      mq.removeEventListener('change', bump)
    }
  }, [])
  return v
}

export function chartTokens() {
  return {
    text: cssVar('--text'),
    secondary: cssVar('--text-secondary'),
    muted: cssVar('--text-muted'),
    grid: cssVar('--grid'),
    axis: cssVar('--axis'),
    surface: cssVar('--surface'),
    border: cssVar('--border'),
    critical: cssVar('--critical'),
    good: cssVar('--good'),
  }
}
