import { Table2, ChartLine } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Series } from '@/types/api'
import { chartTokens, cssVar, seriesColor, useThemeVersion } from './theme'
import { EChart, type EChartsOption } from './EChart'

export interface TimeSeriesProps {
  series: Series[]
  kind?: 'line' | 'area' | 'bar' | 'stacked'
  height?: number
  /** Formats values on the axis and in tooltips. */
  format?: (v: number) => string
  /** Returns a CSS colour for a series; defaults to categorical slots in order. */
  color?: (name: string, index: number) => string
  /** Horizontal reference line, e.g. an alert threshold. */
  threshold?: { value: number; label: string }
  ariaLabel: string
  bucketMs?: number
  onBucketClick?: (from: number, to: number) => void
  showTableToggle?: boolean
}

function timeLabel(t: number, spanMs: number) {
  const d = new Date(t)
  if (spanMs <= 2 * 86_400_000) return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + (spanMs <= 8 * 86_400_000 ? ' ' + d.toLocaleTimeString('en-US', { hour: '2-digit', hour12: false }) + 'h' : '')
}

export function TimeSeriesChart({ series, kind = 'line', height = 220, format = (v) => String(Math.round(v * 100) / 100), color, threshold, ariaLabel, bucketMs, onBucketClick, showTableToggle = true }: TimeSeriesProps) {
  const theme = useThemeVersion()
  const [asTable, setAsTable] = useState(false)
  const option = useMemo<EChartsOption>(() => {
    const t = chartTokens()
    const xs = series[0]?.points.map((p) => p[0]) ?? []
    const span = xs.length > 1 ? xs[xs.length - 1] - xs[0] : 3_600_000
    const multi = series.length > 1
    const bar = kind === 'bar' || kind === 'stacked'
    return {
      animation: false,
      grid: { left: 8, right: 12, top: multi ? 34 : 12, bottom: 4, containLabel: true },
      legend: multi
        ? { top: 0, left: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, itemGap: 14, textStyle: { color: t.secondary, fontSize: 12 }, type: 'scroll', pageTextStyle: { color: t.muted } }
        : undefined,
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: bar ? 'shadow' : 'line', lineStyle: { color: t.axis }, shadowStyle: { color: cssVar('--surface-2') + '99' } },
        backgroundColor: t.surface,
        borderColor: t.border,
        textStyle: { color: t.text, fontSize: 12 },
        confine: true,
        valueFormatter: (v: unknown) => (typeof v === 'number' ? format(v) : String(v)),
      },
      xAxis: {
        type: 'time',
        axisLine: { lineStyle: { color: t.grid } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { color: t.muted, fontSize: 11, hideOverlap: true, formatter: (v: number) => timeLabel(v, span) },
      },
      yAxis: {
        type: 'value',
        // Counts get whole-number ticks (an empty chart would otherwise show 0.2, 0.4…).
        minInterval: series.every((x) => x.points.every((p) => Number.isInteger(p[1]))) ? 1 : undefined,
        splitLine: { lineStyle: { color: t.grid } },
        axisLabel: { color: t.muted, fontSize: 11, formatter: (v: number) => format(v) },
        min: 0,
      },
      series: series.map((s, i) => {
        const c = color ? color(s.name, i) : seriesColor(i + 1)
        const base = { name: s.name, data: s.points, itemStyle: { color: c }, emphasis: { focus: 'series' as const } }
        if (bar) {
          return {
            ...base,
            type: 'bar',
            stack: kind === 'stacked' ? 'total' : undefined,
            barMaxWidth: 18,
            // Rounded data end only on the top segment; a surface-coloured gap separates stack segments.
            itemStyle: { color: c, borderRadius: kind === 'stacked' && i < series.length - 1 ? 0 : [4, 4, 0, 0], borderColor: t.surface, borderWidth: kind === 'stacked' ? 1 : 0 },
          }
        }
        return {
          ...base,
          type: 'line',
          showSymbol: false,
          symbolSize: 8,
          lineStyle: { width: 2, color: c },
          areaStyle: kind === 'area' ? { color: c, opacity: series.length > 1 ? 0.06 : 0.12 } : undefined,
          markLine:
            threshold && i === 0
              ? { silent: true, symbol: 'none', lineStyle: { color: t.critical, type: 'dashed', width: 1 }, label: { formatter: threshold.label, color: t.secondary, fontSize: 11, position: 'insideEndTop' }, data: [{ yAxis: threshold.value }] }
              : undefined,
        }
      }),
    }
    // theme is a dependency so tokens are re-read after a theme switch
  }, [series, kind, format, color, threshold, theme])

  return (
    <div>
      {asTable ? (
        <SeriesTable series={series} format={format} height={height} />
      ) : (
        <EChart
          option={option}
          height={height}
          ariaLabel={ariaLabel}
          onClick={
            onBucketClick && bucketMs
              ? (p) => {
                  const d = p.data as [number, number] | undefined
                  if (d) onBucketClick(d[0], d[0] + bucketMs)
                }
              : undefined
          }
        />
      )}
      {showTableToggle && series.length > 0 && (
        <div className="mt-1 flex justify-end">
          <button
            type="button"
            onClick={() => setAsTable((x) => !x)}
            className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-fg-muted hover:bg-surface-2 hover:text-fg"
            aria-pressed={asTable}
          >
            {asTable ? <ChartLine className="size-3" /> : <Table2 className="size-3" />}
            {asTable ? 'View as chart' : 'View as table'}
          </button>
        </div>
      )}
    </div>
  )
}

function SeriesTable({ series, format, height }: { series: Series[]; format: (v: number) => string; height: number }) {
  const rows = series[0]?.points.map((p, i) => [p[0], ...series.map((s) => s.points[i]?.[1] ?? 0)] as number[]) ?? []
  return (
    <div className="overflow-auto rounded border border-border" style={{ maxHeight: height }}>
      <table className="w-full text-xs tabular">
        <thead className="sticky top-0 bg-surface-2 text-fg-muted">
          <tr>
            <th className="px-2 py-1 text-left font-medium">Time</th>
            {series.map((s) => (
              <th key={s.name} className="px-2 py-1 text-right font-medium">
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows
            .slice()
            .reverse()
            .map((r) => (
              <tr key={r[0]} className="border-t border-border">
                <td className="px-2 py-1 text-fg-secondary">{new Date(r[0]).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}</td>
                {r.slice(1).map((v, i) => (
                  <td key={i} className="px-2 py-1 text-right">
                    {format(v)}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  )
}
