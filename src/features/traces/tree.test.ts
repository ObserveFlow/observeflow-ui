import { describe, expect, it } from 'vitest'
import type { Span } from '@/types/api'
import { buildTree, flatten, selfTime, traceBounds } from './tree'

const span = (id: string, parent: string | null, start: number, duration: number): Span => ({
  trace_id: 't',
  span_id: id,
  parent_span_id: parent,
  service_id: 's',
  service: 'svc',
  environment: 'production',
  name: id,
  kind: 'internal',
  start,
  duration_ms: duration,
  status: 'ok',
  status_message: '',
  attributes: {},
})

describe('trace tree', () => {
  const spans = [span('c2', 'root', 60, 20), span('root', null, 0, 100), span('c1', 'root', 10, 30), span('g', 'c1', 15, 10), span('orphan', 'missing', 5, 5)]

  it('nests children under parents and orders them by start', () => {
    const roots = buildTree(spans)
    expect(roots.map((r) => r.span.span_id)).toEqual(['root', 'orphan'])
    expect(roots[0].children.map((c) => c.span.span_id)).toEqual(['c1', 'c2'])
    expect(roots[0].children[0].children[0].depth).toBe(2)
  })

  it('hides descendants of collapsed spans', () => {
    const roots = buildTree(spans)
    expect(flatten(roots, new Set()).map((n) => n.span.span_id)).toEqual(['root', 'c1', 'g', 'c2', 'orphan'])
    expect(flatten(roots, new Set(['c1'])).map((n) => n.span.span_id)).toEqual(['root', 'c1', 'c2', 'orphan'])
  })

  it('computes bounds and self time', () => {
    expect(traceBounds(spans)).toEqual({ start: 0, end: 100, duration: 100 })
    const root = buildTree(spans)[0]
    expect(selfTime(root)).toBe(50)
    expect(selfTime(root.children[0])).toBe(20)
  })
})
