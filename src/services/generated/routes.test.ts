import { describe, expect, it } from 'vitest'
import { mockRoutes } from '@/services/mock/server'
import { operations } from './api'

// Routes that only exist in the demo backend.
const MOCK_ONLY = [/^\/api\/v1\/dev\//, /\/test-event$/, /\/sample-traffic$/]

describe('API contract', () => {
  it('every mock route is a real server operation', () => {
    const server = new Set(operations.map((o) => `${o.method} ${o.path}`))
    const missing = mockRoutes()
      .filter((r) => !MOCK_ONLY.some((re) => re.test(r.path)))
      .map((r) => `${r.method} ${r.path}`)
      .filter((r) => !server.has(r))
    expect(missing).toEqual([])
  })
})
