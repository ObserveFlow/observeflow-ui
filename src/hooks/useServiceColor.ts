import { useCallback } from 'react'
import { useWorkspace } from '@/app/providers/WorkspaceContext'
import { seriesColor } from '@/components/charts/theme'

/**
 * Colour for a service, fixed by its position in the project's service list,
 * so a service keeps its colour on every chart and under every filter.
 */
export function useServiceColor() {
  const { services } = useWorkspace()
  return useCallback(
    (name: string, fallbackIndex: number) => {
      const i = services.findIndex((s) => s.name === name)
      return seriesColor((i >= 0 ? i : fallbackIndex) + 1)
    },
    [services],
  )
}
