import type { Span } from '@/types/api'

export interface SpanNode {
  span: Span
  depth: number
  children: SpanNode[]
}

/** Builds the span tree (orphans become roots), children ordered by start time. */
export function buildTree(spans: Span[]): SpanNode[] {
  const nodes = new Map<string, SpanNode>()
  for (const s of spans) nodes.set(s.span_id, { span: s, depth: 0, children: [] })
  const roots: SpanNode[] = []
  for (const n of nodes.values()) {
    const parent = n.span.parent_span_id ? nodes.get(n.span.parent_span_id) : undefined
    if (parent) parent.children.push(n)
    else roots.push(n)
  }
  const sort = (xs: SpanNode[], depth: number) => {
    xs.sort((a, b) => a.span.start - b.span.start)
    for (const x of xs) {
      x.depth = depth
      sort(x.children, depth + 1)
    }
  }
  sort(roots, 0)
  return roots
}

/** Depth-first list of visible nodes, skipping children of collapsed spans. */
export function flatten(roots: SpanNode[], collapsed: Set<string>): SpanNode[] {
  const out: SpanNode[] = []
  const walk = (n: SpanNode) => {
    out.push(n)
    if (!collapsed.has(n.span.span_id)) n.children.forEach(walk)
  }
  roots.forEach(walk)
  return out
}

/** Bounds of the whole trace in epoch ms. */
export function traceBounds(spans: Span[]): { start: number; end: number; duration: number } {
  const start = Math.min(...spans.map((s) => s.start))
  const end = Math.max(...spans.map((s) => s.start + s.duration_ms))
  return { start, end, duration: Math.max(end - start, 0.001) }
}

/** Time spent in a span itself, excluding time covered by its children. */
export function selfTime(node: SpanNode): number {
  const s = node.span
  const intervals = node.children
    .map((c) => [Math.max(c.span.start, s.start), Math.min(c.span.start + c.span.duration_ms, s.start + s.duration_ms)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0])
  let covered = 0
  let cur: [number, number] | null = null
  for (const [a, b] of intervals) {
    if (!cur || a > cur[1]) {
      if (cur) covered += cur[1] - cur[0]
      cur = [a, b]
    } else cur[1] = Math.max(cur[1], b)
  }
  if (cur) covered += cur[1] - cur[0]
  return Math.max(0, s.duration_ms - covered)
}
