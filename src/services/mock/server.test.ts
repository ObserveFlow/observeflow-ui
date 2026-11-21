import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '@/services/api/errors'
import type { ApiKey, CreatedApiKey, CreatedInvitation, Issue, IssueState, ItemList, LogEntry, Page, Project, Session, SessionInfo, Trace, TraceSummary } from '@/types/api'
import { replaceDB, setSessionToken } from './db'
import { demoInstall, DEMO_EMAIL, DEMO_PASSWORD, freshInstall } from './seed'
import { mockTransport } from './server'

const call = <T>(method: string, path: string, body?: unknown, query?: Record<string, string | number>) => mockTransport(method, path, { body, query }) as Promise<T>

async function login(email = DEMO_EMAIL, password = DEMO_PASSWORD) {
  return call<Session>('POST', '/api/v1/auth/login', { email, password })
}

const items = async <T>(path: string) => (await call<ItemList<T>>('GET', path)).items

async function projectsOf(s: Session) {
  const org = s.memberships[0].organization.id
  return { org, projects: await items<Project>(`/api/v1/orgs/${org}/projects`) }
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
    await expectStatus(call('GET', '/api/v1/orgs/someone-elses-org/projects'), 404)
    await call('POST', '/api/v1/auth/logout')
    await login('lena@example.com') // viewer
    await expectStatus(call('POST', `/api/v1/orgs/${orgId}/projects`, { name: 'Nope' }), 403)
    const projects = await items<Project>(`/api/v1/orgs/${orgId}/projects`)
    expect(projects.length).toBe(2)
    // A real project under the wrong organization is not found.
    await expectStatus(call('GET', `/api/v1/orgs/someone-elses-org/projects/${projects[0].id}`), 404)
  })

  it('shows an API key secret once and stores only a hash', async () => {
    const s = await login()
    const { org, projects } = await projectsOf(s)
    const base = `/api/v1/orgs/${org}/projects/${projects[0].id}`
    const services = await items<{ id: string; environments: Array<{ id: string }> }>(`${base}/services`)
    const created = await call<CreatedApiKey>('POST', `${base}/services/${services[0].id}/api-keys`, { environment_id: services[0].environments[0].id, kind: 'secret' })
    expect(created.secret).toMatch(/^of_live_[0-9a-f]{48}$/)
    expect(created.secret.startsWith(created.api_key.prefix)).toBe(true)
    const listed = await items<ApiKey>(`${base}/api-keys?service=${services[0].id}`)
    const again = listed.find((k) => k.id === created.api_key.id)!
    expect(JSON.stringify(again)).not.toContain(created.secret)
    expect(again).not.toHaveProperty('hash')
    expect(again.service).toBeTruthy()
    expect(again.legacy).toBe(false)
    const revoked = await call<ApiKey>('POST', `${base}/api-keys/${again.id}/revoke`)
    expect(revoked.revoked_at).not.toBeNull()
    // The key cannot be reached through another project.
    await expectStatus(call('POST', `/api/v1/orgs/${org}/projects/${projects[1].id}/api-keys/${again.id}/revoke`), 404)
  })

  it('requires public keys to list allowed origins', async () => {
    const s = await login()
    const { org, projects } = await projectsOf(s)
    const base = `/api/v1/orgs/${org}/projects/${projects[0].id}`
    const services = await items<{ id: string; environments: Array<{ id: string }> }>(`${base}/services`)
    await expectStatus(call('POST', `${base}/services/${services[0].id}/api-keys`, { environment_id: services[0].environments[0].id, kind: 'public' }), 422)
  })

  it('returns telemetry that agrees across logs, errors and traces', async () => {
    const s = await login()
    const { org, projects } = await projectsOf(s)
    const base = `/api/v1/orgs/${org}/projects/${projects[0].id}`
    const to = Date.now()
    const from = to - 30 * 60_000
    const scope = { from, to }

    // Every listed log is inside the range, newest first, and the count matches paging.
    const all: LogEntry[] = []
    let cursor: string | undefined
    let total = 0
    do {
      const page = await call<Page<LogEntry>>('GET', `${base}/logs`, undefined, { ...scope, limit: 200, ...(cursor ? { cursor } : {}) })
      total = page.total
      all.push(...page.items)
      cursor = page.next_cursor ?? undefined
    } while (cursor)
    expect(all.length).toBe(total)
    expect(all.every((l) => Date.parse(l.timestamp) >= from && Date.parse(l.timestamp) < to)).toBe(true)
    expect([...all].sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1)).map((l) => l.timestamp)).toEqual(all.map((l) => l.timestamp))

    // A trace's id opens the same trace, and its logs carry its trace id.
    const traces = await call<Page<TraceSummary>>('GET', `${base}/traces`, undefined, { ...scope, limit: 5 })
    expect(traces.items.length).toBeGreaterThan(0)
    const t = await call<Trace>('GET', `${base}/traces/${traces.items[0].trace_id}`)
    expect(t.spans[0].trace_id).toBe(traces.items[0].trace_id)
    expect(t.spans.length).toBe(traces.items[0].span_count)
    const traceLogs = await call<Page<LogEntry>>('GET', `${base}/logs`, undefined, { from: from - 3_600_000, to, trace_id: t.trace_id })
    expect(traceLogs.items.length).toBeGreaterThan(0)
    expect(traceLogs.items.every((l) => l.trace_id === t.trace_id)).toBe(true)

    // A trace id from another project is not readable through this project.
    await expectStatus(call('GET', `/api/v1/orgs/${org}/projects/${projects[1].id}/traces/${t.trace_id}`), 404)

    // Issue counts equal the number of events listed for the issue.
    const issues = await call<Page<Issue>>('GET', `${base}/errors`, undefined, { ...scope, limit: 50, sort: 'count' })
    const top = issues.items[0]
    expect(top.trend.reduce((a, b) => a + b, 0)).toBe(top.count)
    const events = await call<Page<{ timestamp: string }>>('GET', `${base}/errors/${top.id}/events`, undefined, { from, to, limit: 100 })
    expect(events.items.length).toBe(Math.min(100, top.count))
  })

  it('updates issue status and validates the assignee', async () => {
    const s = await login()
    const { org, projects } = await projectsOf(s)
    const base = `/api/v1/orgs/${org}/projects/${projects[0].id}`
    const scope = { from: Date.now() - 86_400_000, to: Date.now() }
    const issues = await call<Page<Issue>>('GET', `${base}/errors`, undefined, scope)
    const id = issues.items[0].id
    const updated = await call<IssueState>('PUT', `${base}/issues/${id}`, { status: 'resolved', assignee_id: s.user.id })
    expect(updated).toMatchObject({ status: 'resolved', assignee_id: s.user.id })
    const issue = await call<Issue>('GET', `${base}/errors/${id}`, undefined, scope)
    expect(issue.assignee?.id).toBe(s.user.id)
    await expectStatus(call('PUT', `${base}/issues/${id}`, { status: 'resolved', assignee_id: 'not-a-member' }), 422)
    const unresolved = await call<Page<Issue>>('GET', `${base}/errors`, undefined, { ...scope, status: 'unresolved' })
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
    await expectStatus(call('POST', '/api/v1/orgs', { name: 'Too early' }), 403)
    const mail = await call<Array<{ link: string }>>('GET', '/api/v1/dev/mail')
    const token = new URL(mail[0].link, 'http://x').searchParams.get('token')!
    await call('POST', '/api/v1/auth/verify-email', { token })
    await call('POST', '/api/v1/orgs', { name: 'Fine now' })

    await call('POST', '/api/v1/auth/password-reset', { email: 'new@example.com' })
    const mail2 = await call<Array<{ link: string }>>('GET', '/api/v1/dev/mail')
    const reset = new URL(mail2[0].link, 'http://x').searchParams.get('token')!
    await call('POST', '/api/v1/auth/password-reset/complete', { token: reset, password: 'another-long-1' })
    await expectStatus(call('POST', '/api/v1/auth/password-reset/complete', { token: reset, password: 'another-long-2' }), 400)
    await login('new@example.com', 'another-long-1')
  })

  it('invites by token and joins the organization', async () => {
    const s = await login()
    const org = s.memberships[0].organization.id
    const inv = await call<CreatedInvitation>('POST', `/api/v1/orgs/${org}/invitations`, { email: 'kai@example.com', role: 'viewer' })
    expect(inv.link).toBeNull() // the mock "delivers" to the dev mailbox
    expect(inv).not.toHaveProperty('token')
    const mail = await call<Array<{ to: string; link: string }>>('GET', '/api/v1/dev/mail')
    const token = new URL(mail.find((m) => m.to === 'kai@example.com')!.link, 'http://x').searchParams.get('token')!
    await call('POST', '/api/v1/auth/logout')
    const info = await call<{ email: string; organization: { id: string } }>('GET', `/api/v1/invitations/${token}`)
    expect(info).toMatchObject({ email: 'kai@example.com', organization: { id: org } })
    const joined = await call<Session>('POST', '/api/v1/auth/signup', { name: 'Kai', email: 'kai@example.com', password: 'long-enough-1', invitation_token: token })
    expect(joined.memberships.find((m) => m.organization.id === org)?.role).toBe('viewer')
  })

  it('lists and revokes the user\'s sessions', async () => {
    await login()
    const sessions = await items<SessionInfo>('/api/v1/auth/sessions')
    expect(sessions.some((x) => x.current)).toBe(true)
    const current = sessions.find((x) => x.current)!
    await call('DELETE', `/api/v1/auth/sessions/${current.id}`)
    await expectStatus(call('GET', '/api/v1/auth/me'), 401)
  })

  it('wraps every list in items and requires the slug to delete a project', async () => {
    const s = await login()
    const { org, projects } = await projectsOf(s)
    await expectStatus(call('DELETE', `/api/v1/orgs/${org}/projects/${projects[1].id}`, { confirm: 'wrong' }), 422)
    await call('DELETE', `/api/v1/orgs/${org}/projects/${projects[1].id}`, { confirm: projects[1].slug })
    expect((await items<Project>(`/api/v1/orgs/${org}/projects`)).length).toBe(1)
  })
})
