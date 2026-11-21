import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '@/services/api/errors'
import type { ApiKey, CreatedApiKey, Issue, LogEntry, Page, Project, Session, Trace, TraceSummary } from '@/types/api'
import { replaceDB, setSessionToken } from './db'
import { demoInstall, DEMO_EMAIL, DEMO_PASSWORD, freshInstall } from './seed'
import { mockTransport } from './server'

const call = <T>(method: string, path: string, body?: unknown, query?: Record<string, string | number>) => mockTransport(method, path, { body, query }) as Promise<T>

async function login(email = DEMO_EMAIL, password = DEMO_PASSWORD) {
  return call<Session>('POST', '/api/v1/auth/login', { email, password })
}

async function expectStatus(p: Promise<unknown>, status: number) {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError)
    expect((e as ApiError).status).toBe(status)
    return e as ApiError
  }
  throw new Error(`expected HTTP ${status}`)
}

describe('mock backend', () => {
  beforeEach(() => {
    replaceDB(demoInstall())
    setSessionToken(null)
  })

  it('requires a session for management APIs and rejects bad credentials with one message', async () => {
    await expectStatus(call('GET', '/api/v1/auth/me'), 401)
    const e1 = await expectStatus(login(DEMO_EMAIL, 'wrong-password'), 401)
    const e2 = await expectStatus(login('nobody@example.com', 'whatever-123'), 401)
    expect(e1.message).toBe(e2.message)
    const s = await login()
    expect(s.user.email).toBe(DEMO_EMAIL)
    expect(s.memberships[0].role).toBe('owner')
  })

  it('hides other organizations and enforces roles', async () => {
    const s = await login()
    const orgId = s.memberships[0].organization.id
    await expectStatus(call('GET', '/api/v1/projects', undefined, { organization_id: 'someone-elses-org' }), 404)
    await call('POST', '/api/v1/auth/logout')
    await login('lena@example.com') // viewer
    await expectStatus(call('POST', '/api/v1/projects', { organization_id: orgId, name: 'Nope' }), 403)
    const projects = await call<Project[]>('GET', '/api/v1/projects', undefined, { organization_id: orgId })
    expect(projects.length).toBe(2)
  })

  it('shows an API key secret once and stores only a hash', async () => {
    const s = await login()
    const projects = await call<Project[]>('GET', '/api/v1/projects', undefined, { organization_id: s.memberships[0].organization.id })
    const services = await call<Array<{ id: string; environments: Array<{ id: string }> }>>('GET', `/api/v1/projects/${projects[0].id}/services`)
    const created = await call<CreatedApiKey>('POST', `/api/v1/services/${services[0].id}/api-keys`, { environment_id: services[0].environments[0].id, kind: 'secret' })
    expect(created.secret).toMatch(/^of_live_[0-9a-f]{48}$/)
    expect(created.secret.startsWith(created.api_key.prefix)).toBe(true)
    const listed = await call<ApiKey[]>('GET', `/api/v1/services/${services[0].id}/api-keys`)
    const again = listed.find((k) => k.id === created.api_key.id)!
    expect(JSON.stringify(again)).not.toContain(created.secret)
    expect(again).not.toHaveProperty('hash')
    const revoked = await call<ApiKey>('POST', `/api/v1/api-keys/${again.id}/revoke`)
    expect(revoked.revoked_at).not.toBeNull()
  })

  it('requires public keys to list allowed origins', async () => {
    const s = await login()
    const projects = await call<Project[]>('GET', '/api/v1/projects', undefined, { organization_id: s.memberships[0].organization.id })
    const services = await call<Array<{ id: string; environments: Array<{ id: string }> }>>('GET', `/api/v1/projects/${projects[0].id}/services`)
    await expectStatus(call('POST', `/api/v1/services/${services[0].id}/api-keys`, { environment_id: services[0].environments[0].id, kind: 'public' }), 422)
  })

  it('returns telemetry that agrees across logs, errors and traces', async () => {
    const s = await login()
    const projects = await call<Project[]>('GET', '/api/v1/projects', undefined, { organization_id: s.memberships[0].organization.id })
    const project_id = projects[0].id
    const to = Date.now()
    const from = to - 30 * 60_000
    const scope = { project_id, from, to }

    // Every listed log is inside the range, newest first, and the count matches paging.
    const all: LogEntry[] = []
    let cursor: string | undefined
    let total = 0
    do {
      const page = await call<Page<LogEntry>>('GET', '/api/v1/logs', undefined, { ...scope, limit: 200, ...(cursor ? { cursor } : {}) })
      total = page.total
      all.push(...page.items)
      cursor = page.next_cursor ?? undefined
    } while (cursor)
    expect(all.length).toBe(total)
    expect(all.every((l) => Date.parse(l.timestamp) >= from && Date.parse(l.timestamp) < to)).toBe(true)
    expect([...all].sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1)).map((l) => l.timestamp)).toEqual(all.map((l) => l.timestamp))

    // A trace's id opens the same trace, and its logs carry its trace id.
    const traces = await call<Page<TraceSummary>>('GET', '/api/v1/traces', undefined, { ...scope, limit: 5 })
    expect(traces.items.length).toBeGreaterThan(0)
    const t = await call<Trace>('GET', `/api/v1/traces/${traces.items[0].trace_id}`, undefined, { project_id })
    expect(t.spans[0].trace_id).toBe(traces.items[0].trace_id)
    expect(t.spans.length).toBe(traces.items[0].span_count)
    const traceLogs = await call<Page<LogEntry>>('GET', '/api/v1/logs', undefined, { project_id, from: from - 3_600_000, to, trace_id: t.trace_id })
    expect(traceLogs.items.length).toBeGreaterThan(0)
    expect(traceLogs.items.every((l) => l.trace_id === t.trace_id)).toBe(true)

    // A trace id from another project is not readable through this project.
    await expectStatus(call('GET', `/api/v1/traces/${t.trace_id}`, undefined, { project_id: projects[1].id }), 404)

    // Issue counts equal the number of events listed for the issue.
    const issues = await call<Page<Issue>>('GET', '/api/v1/errors', undefined, { ...scope, limit: 50, sort: 'count' })
    const top = issues.items[0]
    expect(top.trend.reduce((a, b) => a + b, 0)).toBe(top.count)
    const events = await call<Page<{ timestamp: string }>>('GET', `/api/v1/errors/${top.id}/events`, undefined, { project_id, from, to, limit: 100 })
    expect(events.items.length).toBe(Math.min(100, top.count))
  })

  it('updates issue status and validates the assignee', async () => {
    const s = await login()
    const projects = await call<Project[]>('GET', '/api/v1/projects', undefined, { organization_id: s.memberships[0].organization.id })
    const scope = { project_id: projects[0].id, from: Date.now() - 86_400_000, to: Date.now() }
    const issues = await call<Page<Issue>>('GET', '/api/v1/errors', undefined, scope)
    const id = issues.items[0].id
    const updated = await call<Issue>('PATCH', `/api/v1/errors/${id}?project_id=${projects[0].id}`, { status: 'resolved', assignee_id: s.user.id })
    expect(updated.status).toBe('resolved')
    expect(updated.assignee?.id).toBe(s.user.id)
    await expectStatus(call('PATCH', `/api/v1/errors/${id}?project_id=${projects[0].id}`, { assignee_id: 'not-a-member' }), 422)
    const unresolved = await call<Page<Issue>>('GET', '/api/v1/errors', undefined, { ...scope, status: 'unresolved' })
    expect(unresolved.items.some((i) => i.id === id)).toBe(false)
  })

  it('runs first-admin setup once on a fresh install', async () => {
    replaceDB(freshInstall())
    const status = await call<{ initialized: boolean; public_signup: boolean }>('GET', '/api/v1/system/status')
    expect(status).toMatchObject({ initialized: false, public_signup: false })
    await expectStatus(call('POST', '/api/v1/auth/signup', { name: 'X', email: 'x@example.com', password: 'long-enough-1' }), 403)
    const s = await call<Session>('POST', '/api/v1/setup', { name: 'Root', email: 'root@example.com', password: 'long-enough-1', organization_name: 'Initech' })
    expect(s.memberships[0]).toMatchObject({ role: 'owner', organization: { name: 'Initech' } })
    await expectStatus(call('POST', '/api/v1/setup', { name: 'Root', email: 'r2@example.com', password: 'long-enough-1', organization_name: 'Again' }), 409)
  })

  it('verifies email and resets passwords through emailed tokens', async () => {
    const s = await call<Session>('POST', '/api/v1/auth/signup', { name: 'New Person', email: 'new@example.com', password: 'long-enough-1' })
    expect(s.user.email_verified).toBe(false)
    await expectStatus(call('POST', '/api/v1/organizations', { name: 'Too early' }), 403)
    const mail = await call<Array<{ link: string }>>('GET', '/api/v1/dev/mail')
    const token = new URL(mail[0].link, 'http://x').searchParams.get('token')!
    await call('POST', '/api/v1/auth/verify-email', { token })
    await call('POST', '/api/v1/organizations', { name: 'Fine now' })

    await call('POST', '/api/v1/auth/forgot-password', { email: 'new@example.com' })
    const mail2 = await call<Array<{ link: string }>>('GET', '/api/v1/dev/mail')
    const reset = new URL(mail2[0].link, 'http://x').searchParams.get('token')!
    await call('POST', '/api/v1/auth/reset-password', { token: reset, password: 'another-long-1' })
    await expectStatus(call('POST', '/api/v1/auth/reset-password', { token: reset, password: 'another-long-2' }), 400)
    await login('new@example.com', 'another-long-1')
  })
})
