import { ApiError } from '@/services/api/errors'
import type { Query, RequestOptions } from '@/services/api/client'
import { slugify } from '@/lib/utils'
import type {
  AlertRule,
  ApiKey,
  CreatedApiKey,
  DestinationType,
  Environment,
  Invitation,
  IssueStatus,
  Language,
  LogSeverity,
  Member,
  NotificationDestination,
  Organization,
  Project,
  Role,
  Service,
  Session,
  SystemStatus,
  UsageResponse,
  User,
} from '@/types/api'
import { getSessionToken, loadDB, replaceDB, saveDB, setSessionToken, type DB, type StoredService, type StoredUser } from './db'
import {
  alertHistory,
  getEvent,
  getIssue,
  getTrace,
  issueEvents,
  issueExists,
  logHistogram,
  metrics,
  overview,
  queryIssues,
  queryLogs,
  queryTraces,
  usageForDay,
  type Ctx,
  type Filters,
} from './queries'
import { randomHex, randomId, sha256Hex } from './rng'
import { demoInstall, freshInstall, SDK_FOR } from './seed'
import { buildModel, type ProjectModel, type SvcInfo } from './telemetry'

// An in-browser stand-in for observeflow-server's REST API. It enforces the
// same rules the real server must: sessions for management APIs, organization
// membership and roles for every resource, hashed API keys shown once.

type Params = Record<string, string>
interface Req {
  params: Params
  query: Record<string, string>
  body: Record<string, unknown>
  db: DB
}
type Handler = (req: Req) => unknown | Promise<unknown>

const routes: Array<{ method: string; pattern: string; re: RegExp; keys: string[]; handler: Handler }> = []

/** The mock's routes in OpenAPI form (/orgs/{org}), for the contract test. */
export const mockRoutes = () => routes.map((r) => ({ method: r.method, path: r.pattern.replace(/:([a-z_]+)/g, '{$1}') }))

function route(method: string, pattern: string, handler: Handler) {
  const keys: string[] = []
  const re = new RegExp(
    '^' +
      pattern.replace(/:([a-z_]+)/g, (_, k) => {
        keys.push(k)
        return '([^/]+)'
      }) +
      '$',
  )
  routes.push({ method, pattern, re, keys, handler })
}

const fail = (status: number, code: string, message: string, fields?: Record<string, string>): never => {
  throw new ApiError(status, code, message, fields)
}

const now = () => new Date().toISOString()
const ROLE_RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 }
const db = () => loadDB(demoInstall)

// ------------------------------------------------------------------ helpers

function str(body: Record<string, unknown>, key: string, opts: { min?: number; max?: number; optional?: boolean } = {}): string {
  const v = body[key]
  if (v === undefined || v === null || v === '') {
    if (opts.optional) return ''
    return fail(422, 'validation_failed', `${key} is required`, { [key]: 'Required' })
  }
  if (typeof v !== 'string') return fail(422, 'validation_failed', `${key} must be a string`, { [key]: 'Must be text' })
  const s = v.trim()
  if (opts.min && s.length < opts.min) fail(422, 'validation_failed', `${key} must be at least ${opts.min} characters`, { [key]: `At least ${opts.min} characters` })
  if (opts.max && s.length > opts.max) fail(422, 'validation_failed', `${key} must be at most ${opts.max} characters`, { [key]: `At most ${opts.max} characters` })
  return s
}

function email(body: Record<string, unknown>): string {
  const e = str(body, 'email').toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(422, 'validation_failed', 'Enter a valid email address', { email: 'Invalid email address' })
  return e
}

function password(body: Record<string, unknown>, key = 'password'): string {
  const p = body[key]
  if (typeof p !== 'string' || p.length < 10) fail(422, 'validation_failed', 'Password must be at least 10 characters', { [key]: 'At least 10 characters' })
  return p as string
}

function publicUser(u: StoredUser): User {
  return { id: u.id, email: u.email, name: u.name, email_verified: u.email_verified, created_at: u.created_at }
}

function currentUser(d: DB): StoredUser {
  const token = getSessionToken()
  const s = token && d.sessions.find((x) => x.token === token)
  const u = s && d.users.find((x) => x.id === s.user_id)
  if (!u) return fail(401, 'unauthenticated', 'Sign in to continue')
  return u
}

function sessionFor(d: DB, u: StoredUser): Session {
  return {
    user: publicUser(u),
    memberships: d.members
      .filter((m) => m.user_id === u.id)
      .map((m) => ({ organization: d.orgs.find((o) => o.id === m.organization_id)!, role: m.role }))
      .filter((m) => m.organization),
  }
}

function startSession(d: DB, u: StoredUser) {
  const token = randomHex(24)
  d.sessions.push({ token, user_id: u.id, created_at: now() })
  setSessionToken(token)
}

/** Checks the signed-in user's role in an organization. */
function requireOrg(d: DB, orgId: string | undefined, min: Role = 'viewer'): { user: StoredUser; role: Role; org: Organization } {
  const user = currentUser(d)
  const org = d.orgs.find((o) => o.id === orgId)
  const m = org && d.members.find((x) => x.organization_id === org.id && x.user_id === user.id)
  // Do not reveal whether the organization exists.
  if (!org || !m) return fail(404, 'not_found', 'Organization not found')
  if (ROLE_RANK[m.role] < ROLE_RANK[min]) fail(403, 'forbidden', `This action needs the ${min} role or higher`)
  return { user, role: m.role, org }
}

function requireProject(d: DB, projectId: string | undefined, min: Role = 'viewer') {
  const p = d.projects.find((x) => x.id === projectId)
  if (!p) return fail(404, 'not_found', 'Project not found')
  const access = requireOrg(d, p.organization_id, min)
  return { ...access, project: p }
}

function requireService(d: DB, serviceId: string | undefined, min: Role = 'viewer') {
  const s = d.services.find((x) => x.id === serviceId)
  if (!s) return fail(404, 'not_found', 'Service not found')
  const access = requireProject(d, s.project_id, min)
  return { ...access, service: s }
}

function audit(d: DB, orgId: string, actor: StoredUser, action: string, target: string) {
  d.audit.unshift({ id: randomId(), organization_id: orgId, actor: actor.name, action, target, created_at: now(), ip: '127.0.0.1' })
  if (d.audit.length > 500) d.audit.length = 500
}

function sendMail(d: DB, to: string, subject: string, link: string) {
  d.mail.unshift({ id: randomId(), to, subject, link, sent_at: now() })
  if (d.mail.length > 50) d.mail.length = 50
}

function projectOut(d: DB, p: DB['projects'][number]): Project {
  return { ...p, service_count: d.services.filter((s) => s.project_id === p.id).length }
}

function serviceOut(d: DB, s: StoredService): Service {
  const { traffic_since, ...rest } = s
  const tests = d.test_events.filter((t) => t.service_id === s.id)
  const lastTest = tests.length ? tests[tests.length - 1].timestamp : null
  const trafficSeen = traffic_since && Date.parse(traffic_since) <= Date.now() ? new Date(Date.now() - 15_000).toISOString() : null
  return {
    ...rest,
    environments: d.environments.filter((e) => e.service_id === s.id),
    last_seen_at: [trafficSeen, lastTest].filter(Boolean).sort().pop() ?? null,
  }
}

function keyOut(k: DB['api_keys'][number]): ApiKey {
  const { hash: _hash, ...rest } = k
  void _hash
  const svc = db().services.find((s) => s.id === k.service_id)
  return { ...rest, service: svc?.name ?? '', legacy: (rest as Partial<ApiKey>).legacy ?? false }
}

function memberOut(d: DB, m: DB['members'][number]): Member {
  const u = d.users.find((x) => x.id === m.user_id)!
  return { id: m.id, organization_id: m.organization_id, role: m.role, joined_at: m.joined_at, user: { id: u.id, email: u.email, name: u.name } }
}

function inviteOut(i: DB['invitations'][number]): Invitation {
  const { token: _t, ...rest } = i
  void _t
  return { ...rest, status: rest.status === 'pending' && Date.parse(rest.expires_at) < Date.now() ? 'expired' : rest.status }
}

const LANGUAGES: Language[] = ['go', 'javascript', 'react', 'node', 'python', 'php', 'java', 'other']

// ------------------------------------------------------------------ telemetry context

const modelCache = new Map<string, ProjectModel>()

function modelFor(d: DB, projectId: string): ProjectModel {
  const p = d.projects.find((x) => x.id === projectId)!
  const svcs: SvcInfo[] = d.services
    .filter((s) => s.project_id === projectId && s.traffic_since)
    .map((s) => ({
      id: s.id,
      name: s.name,
      language: s.integration.language,
      envs: d.environments.filter((e) => e.service_id === s.id).map((e) => e.name).sort((a, b) => (a === 'production' ? -1 : b === 'production' ? 1 : a.localeCompare(b))),
      since: Date.parse(s.traffic_since!),
      frontend: s.integration.language === 'react' || s.integration.language === 'javascript',
    }))
    .filter((s) => s.envs.length)
  const key = projectId + JSON.stringify(svcs) + p.name + p.description
  let m = modelCache.get(key)
  if (!m) {
    m = buildModel(p, svcs)
    modelCache.set(key, m)
  }
  return m
}

function ctxFor(d: DB, projectId: string): Ctx {
  const model = modelFor(d, projectId)
  // Test events may come from services without generated traffic; keep them addressable.
  const extra = d.services.filter((s) => s.project_id === projectId && !model.services.some((x) => x.id === s.id))
  const fullModel: ProjectModel = extra.length
    ? {
        ...model,
        services: [
          ...model.services,
          ...extra.map((s) => ({ id: s.id, name: s.name, language: s.integration.language, envs: d.environments.filter((e) => e.service_id === s.id).map((e) => e.name), since: Infinity, frontend: false })),
        ],
      }
    : model
  return {
    model: fullModel,
    tests: d.test_events.filter((t) => t.project_id === projectId),
    issueState: d.issue_state,
    users: new Map(d.users.map((u) => [u.id, { id: u.id, name: u.name, email: u.email }])),
  }
}

function list(q: Record<string, string>, key: string): string[] {
  return q[key] ? q[key].split(',').filter(Boolean) : []
}

function filters(q: Record<string, string>): Filters {
  const to = Number(q.to) || Date.now()
  const from = Number(q.from) || to - 86_400_000
  if (from >= to) fail(422, 'validation_failed', 'from must be before to')
  return { from, to, service_ids: list(q, 'service_id'), environments: list(q, 'environment') }
}

function limitOf(q: Record<string, string>, def: number, max = 200) {
  const n = Number(q.limit)
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.floor(n)) : def
}

// ------------------------------------------------------------------ system & auth

route('GET', '/api/v1/system/status', ({ db }): SystemStatus => ({
  initialized: db.initialized,
  public_signup: db.public_signup,
  email_delivery: false,
  version: '0.1.0-mock',
  mode: 'mock',
}))

route('PATCH', '/api/v1/system/settings', ({ db, body }) => {
  const u = currentUser(db)
  if (!db.members.some((m) => m.user_id === u.id && m.role === 'owner')) fail(403, 'forbidden', 'Only an owner can change instance settings')
  if (typeof body.public_signup === 'boolean') db.public_signup = body.public_signup
  return { public_signup: db.public_signup }
})

route('POST', '/api/v1/setup', async ({ db, body }) => {
  if (db.initialized) fail(409, 'already_initialized', 'This installation already has an administrator')
  const name = str(body, 'name', { max: 100 })
  const e = email(body)
  const pw = password(body)
  const orgName = str(body, 'organization_name', { max: 100 })
  const user: StoredUser = { id: randomId(), email: e, name, email_verified: true, created_at: now(), password_hash: await sha256Hex(pw) }
  db.users.push(user)
  const org = createOrg(db, user, orgName)
  db.initialized = true
  startSession(db, user)
  audit(db, org.id, user, 'instance.initialized', e)
  return sessionFor(db, user)
})

route('POST', '/api/v1/auth/signup', async ({ db, body }) => {
  const name = str(body, 'name', { max: 100 })
  const e = email(body)
  const pw = password(body)
  const inviteToken = typeof body.invitation_token === 'string' ? body.invitation_token : ''
  const invite = inviteToken ? db.invitations.find((i) => i.token === inviteToken && i.status === 'pending') : undefined
  if (!db.public_signup && !invite) fail(403, 'signup_disabled', 'Sign-up is disabled on this installation. Ask an administrator for an invitation.')
  if (db.users.some((u) => u.email === e)) fail(409, 'email_taken', 'An account with this email already exists', { email: 'Already registered' })
  const user: StoredUser = { id: randomId(), email: e, name, email_verified: !!invite && invite.email === e, created_at: now(), password_hash: await sha256Hex(pw) }
  db.users.push(user)
  if (!user.email_verified) issueVerification(db, user)
  if (invite && invite.email === e) acceptInvite(db, invite, user)
  startSession(db, user)
  return sessionFor(db, user)
})

function issueVerification(d: DB, u: StoredUser) {
  const token = randomHex(16)
  d.tokens.push({ token, kind: 'verify', user_id: u.id, expires_at: new Date(Date.now() + 86_400_000).toISOString() })
  sendMail(d, u.email, 'Verify your email address', `/verify-email?token=${token}`)
}

route('POST', '/api/v1/auth/login', async ({ db, body }) => {
  const e = email(body)
  const pw = typeof body.password === 'string' ? body.password : ''
  const u = db.users.find((x) => x.email === e)
  // Same message for unknown email and wrong password.
  if (!u || u.password_hash !== (await sha256Hex(pw))) fail(401, 'invalid_credentials', 'Incorrect email or password')
  startSession(db, u!)
  return sessionFor(db, u!)
})

route('POST', '/api/v1/auth/logout', ({ db }) => {
  const t = getSessionToken()
  db.sessions = db.sessions.filter((s) => s.token !== t)
  setSessionToken(null)
  return undefined
})

route('GET', '/api/v1/auth/me', ({ db }) => sessionFor(db, currentUser(db)))

route('GET', '/api/v1/auth/sessions', ({ db }) => {
  const u = currentUser(db)
  const current = getSessionToken()
  return db.sessions
    .filter((x) => x.user_id === u.id)
    .map((x) => ({ id: x.token.slice(0, 16), created_at: x.created_at, last_seen_at: x.created_at, ip: '127.0.0.1', user_agent: navigator.userAgent, current: x.token === current }))
})

route('DELETE', '/api/v1/auth/sessions/:id', ({ db, params }) => {
  const u = currentUser(db)
  const before = db.sessions.length
  db.sessions = db.sessions.filter((x) => !(x.user_id === u.id && x.token.startsWith(params.id)))
  if (db.sessions.length === before) fail(404, 'not_found', 'Session not found')
  return undefined
})
route('PATCH', '/api/v1/auth/me', ({ db, body }) => {
  const u = currentUser(db)
  u.name = str(body, 'name', { max: 100 })
  return sessionFor(db, u)
})

route('POST', '/api/v1/auth/password', async ({ db, body }) => {
  const u = currentUser(db)
  if (u.password_hash !== (await sha256Hex(String(body.current_password ?? '')))) fail(422, 'validation_failed', 'Current password is incorrect', { current_password: 'Incorrect' })
  u.password_hash = await sha256Hex(password(body, 'new_password'))
  const t = getSessionToken()
  db.sessions = db.sessions.filter((s) => s.user_id !== u.id || s.token === t)
  return undefined
})

route('POST', '/api/v1/auth/verify-email', ({ db, body }) => {
  const token = str(body, 'token')
  const t = db.tokens.find((x) => x.token === token && x.kind === 'verify')
  if (!t || Date.parse(t.expires_at) < Date.now()) fail(400, 'invalid_token', 'This verification link is invalid or has expired')
  const u = db.users.find((x) => x.id === t!.user_id)!
  u.email_verified = true
  db.tokens = db.tokens.filter((x) => x !== t)
  return { verified: true }
})

route('POST', '/api/v1/auth/verify-email/resend', ({ db }) => {
  const u = currentUser(db)
  if (!u.email_verified) issueVerification(db, u)
  return undefined
})

route('POST', '/api/v1/auth/password-reset', ({ db, body }) => {
  const e = email(body)
  const u = db.users.find((x) => x.email === e)
  if (u) {
    const token = randomHex(16)
    db.tokens.push({ token, kind: 'reset', user_id: u.id, expires_at: new Date(Date.now() + 3_600_000).toISOString() })
    sendMail(db, u.email, 'Reset your password', `/reset-password?token=${token}`)
  }
  // Always succeed so the endpoint does not reveal which emails exist.
  return undefined
})

route('POST', '/api/v1/auth/password-reset/complete', async ({ db, body }) => {
  const token = str(body, 'token')
  const t = db.tokens.find((x) => x.token === token && x.kind === 'reset')
  if (!t || Date.parse(t.expires_at) < Date.now()) fail(400, 'invalid_token', 'This reset link is invalid or has expired')
  const u = db.users.find((x) => x.id === t!.user_id)!
  u.password_hash = await sha256Hex(password(body))
  db.tokens = db.tokens.filter((x) => x.user_id !== u.id || x.kind !== 'reset')
  db.sessions = db.sessions.filter((s) => s.user_id !== u.id)
  return undefined
})

// Mock-only helpers: the dev mailbox and resetting the demo.
route('GET', '/api/v1/dev/mail', ({ db }) => db.mail)
route('POST', '/api/v1/dev/reset', ({ body }) => {
  const fresh = body.mode === 'fresh'
  replaceDB(fresh ? freshInstall() : demoInstall())
  setSessionToken(null)
  modelCache.clear()
  return undefined
})

// ------------------------------------------------------------------ organizations

function createOrg(d: DB, user: StoredUser, name: string): Organization {
  let slug = slugify(name) || 'org'
  while (d.orgs.some((o) => o.slug === slug)) slug += '-' + randomHex(2)
  const org: Organization = {
    id: randomId(),
    name,
    slug,
    created_at: now(),
    settings: { require_email_verification: true, allowed_email_domains: [], default_member_role: 'member' },
  }
  d.orgs.push(org)
  d.members.push({ id: randomId(), organization_id: org.id, user_id: user.id, role: 'owner', joined_at: now() })
  return org
}

route('GET', '/api/v1/orgs', ({ db }) => sessionFor(db, currentUser(db)).memberships.map((m) => ({ ...m.organization, role: m.role })))

route('POST', '/api/v1/orgs', ({ db, body }) => {
  const u = currentUser(db)
  if (!u.email_verified) fail(403, 'email_unverified', 'Verify your email address before creating an organization')
  const org = createOrg(db, u, str(body, 'name', { min: 2, max: 100 }))
  audit(db, org.id, u, 'organization.created', org.name)
  return org
})

route('GET', '/api/v1/orgs/:org', ({ db, params }) => requireOrg(db, params.org).org)

route('PATCH', '/api/v1/orgs/:org', ({ db, params, body }) => {
  const { org, user } = requireOrg(db, params.org, 'admin')
  if (body.name !== undefined) org.name = str(body, 'name', { min: 2, max: 100 })
  if (body.settings && typeof body.settings === 'object') {
    const s = body.settings as Partial<Organization['settings']>
    if (typeof s.require_email_verification === 'boolean') org.settings.require_email_verification = s.require_email_verification
    if (Array.isArray(s.allowed_email_domains)) org.settings.allowed_email_domains = s.allowed_email_domains.map((x) => String(x).trim().toLowerCase()).filter(Boolean)
    if (s.default_member_role && ['viewer', 'member', 'admin'].includes(s.default_member_role)) org.settings.default_member_role = s.default_member_role
  }
  audit(db, org.id, user, 'organization.updated', org.name)
  return org
})

route('DELETE', '/api/v1/orgs/:org', ({ db, params, body }) => {
  const { org } = requireOrg(db, params.org, 'owner')
  if (body.confirm !== org.slug) fail(422, 'validation_failed', `Type ${org.slug} to confirm`, { confirm: `Type ${org.slug} to confirm` })
  const projectIds = db.projects.filter((p) => p.organization_id === org.id).map((p) => p.id)
  const serviceIds = db.services.filter((s) => projectIds.includes(s.project_id)).map((s) => s.id)
  db.orgs = db.orgs.filter((o) => o.id !== org.id)
  db.members = db.members.filter((m) => m.organization_id !== org.id)
  db.invitations = db.invitations.filter((i) => i.organization_id !== org.id)
  db.projects = db.projects.filter((p) => p.organization_id !== org.id)
  db.services = db.services.filter((s) => !serviceIds.includes(s.id))
  db.environments = db.environments.filter((e) => !serviceIds.includes(e.service_id))
  db.api_keys = db.api_keys.filter((k) => k.organization_id !== org.id)
  db.rules = db.rules.filter((r) => !projectIds.includes(r.project_id))
  db.destinations = db.destinations.filter((x) => x.organization_id !== org.id)
  db.audit = db.audit.filter((a) => a.organization_id !== org.id)
  return undefined
})

route('GET', '/api/v1/orgs/:org/members', ({ db, params }) => {
  const { org } = requireOrg(db, params.org)
  return db.members.filter((m) => m.organization_id === org.id).map((m) => memberOut(db, m))
})

route('PATCH', '/api/v1/orgs/:org/members/:user', ({ db, params, body }) => {
  const m = db.members.find((x) => x.organization_id === params.org && x.user_id === params.user)
  const { user, role, org } = requireOrg(db, m?.organization_id, 'admin')
  const next = body.role as Role
  if (!['owner', 'admin', 'member', 'viewer'].includes(next)) fail(422, 'validation_failed', 'Unknown role')
  if ((next === 'owner' || m!.role === 'owner') && role !== 'owner') fail(403, 'forbidden', 'Only an owner can grant or remove the owner role')
  if (m!.role === 'owner' && next !== 'owner' && db.members.filter((x) => x.organization_id === org.id && x.role === 'owner').length === 1)
    fail(409, 'last_owner', 'An organization needs at least one owner')
  m!.role = next
  audit(db, org.id, user, 'member.role_changed', `${db.users.find((u) => u.id === m!.user_id)?.email} → ${next}`)
  return memberOut(db, m!)
})

route('DELETE', '/api/v1/orgs/:org/members/:user', ({ db, params }) => {
  const m = db.members.find((x) => x.organization_id === params.org && x.user_id === params.user)
  const self = currentUser(db)
  const { user, role, org } = requireOrg(db, m?.organization_id, m?.user_id === self.id ? 'viewer' : 'admin')
  if (m!.role === 'owner' && role !== 'owner') fail(403, 'forbidden', 'Only an owner can remove an owner')
  if (m!.role === 'owner' && db.members.filter((x) => x.organization_id === org.id && x.role === 'owner').length === 1)
    fail(409, 'last_owner', 'An organization needs at least one owner')
  db.members = db.members.filter((x) => x !== m)
  audit(db, org.id, user, 'member.removed', db.users.find((u) => u.id === m!.user_id)?.email ?? '')
  return undefined
})

route('GET', '/api/v1/orgs/:org/invitations', ({ db, params }) => {
  const { org } = requireOrg(db, params.org, 'admin')
  return db.invitations.filter((i) => i.organization_id === org.id && i.status !== 'revoked' && i.status !== 'accepted').map(inviteOut)
})

route('POST', '/api/v1/orgs/:org/invitations', ({ db, params, body }) => {
  const { org, user, role } = requireOrg(db, params.org, 'admin')
  const e = email(body)
  const r = (body.role as Role) ?? org.settings.default_member_role
  if (!['admin', 'member', 'viewer', 'owner'].includes(r)) fail(422, 'validation_failed', 'Unknown role')
  if (r === 'owner' && role !== 'owner') fail(403, 'forbidden', 'Only an owner can invite owners')
  if (org.settings.allowed_email_domains.length && !org.settings.allowed_email_domains.includes(e.split('@')[1]))
    fail(422, 'validation_failed', `Only ${org.settings.allowed_email_domains.join(', ')} addresses can join`, { email: 'Domain not allowed' })
  const existing = db.users.find((u) => u.email === e)
  if (existing && db.members.some((m) => m.organization_id === org.id && m.user_id === existing.id)) fail(409, 'already_member', `${e} is already a member`, { email: 'Already a member' })
  db.invitations = db.invitations.filter((i) => !(i.organization_id === org.id && i.email === e && i.status === 'pending'))
  const token = randomHex(16)
  const inv = { id: randomId(), organization_id: org.id, email: e, role: r, status: 'pending' as const, invited_by: user.name, created_at: now(), expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), token }
  db.invitations.push(inv)
  sendMail(db, e, `${user.name} invited you to ${org.name} on ObserveFlow`, `/accept-invite?token=${token}`)
  audit(db, org.id, user, 'invitation.created', e)
  return { ...inviteOut(inv), link: null }
})

route('DELETE', '/api/v1/orgs/:org/invitations/:id', ({ db, params }) => {
  const inv = db.invitations.find((i) => i.id === params.id && i.organization_id === params.org)
  const { user, org } = requireOrg(db, inv?.organization_id, 'admin')
  inv!.status = 'revoked'
  audit(db, org.id, user, 'invitation.revoked', inv!.email)
  return undefined
})

route('GET', '/api/v1/invitations/:token', ({ db, params }) => {
  const inv = db.invitations.find((i) => i.token === params.token)
  if (!inv || inv.status !== 'pending' || Date.parse(inv.expires_at) < Date.now()) fail(404, 'invalid_token', 'This invitation is invalid or has expired')
  const org = db.orgs.find((o) => o.id === inv!.organization_id)!
  return { email: inv!.email, role: inv!.role, organization: { id: org.id, name: org.name }, invited_by: inv!.invited_by, expires_at: inv!.expires_at }
})

function acceptInvite(d: DB, inv: DB['invitations'][number], user: StoredUser) {
  if (!d.members.some((m) => m.organization_id === inv.organization_id && m.user_id === user.id)) {
    d.members.push({ id: randomId(), organization_id: inv.organization_id, user_id: user.id, role: inv.role, joined_at: now() })
  }
  inv.status = 'accepted'
  audit(d, inv.organization_id, user, 'invitation.accepted', user.email)
}

route('POST', '/api/v1/invitations/:token/accept', ({ db, params }) => {
  const user = currentUser(db)
  const inv = db.invitations.find((i) => i.token === params.token && i.status === 'pending')
  if (!inv || Date.parse(inv.expires_at) < Date.now()) fail(404, 'invalid_token', 'This invitation is invalid or has expired')
  if (inv!.email !== user.email) fail(403, 'wrong_account', `This invitation is for ${inv!.email}. Sign in with that account to accept it.`)
  acceptInvite(db, inv!, user)
  return sessionFor(db, user)
})

route('GET', '/api/v1/orgs/:org/audit-log', ({ db, params, query }) => {
  const { org } = requireOrg(db, params.org, 'admin')
  return db.audit.filter((a) => a.organization_id === org.id).slice(0, limitOf(query, 100, 500))
})

// ------------------------------------------------------------------ projects & services

route('GET', '/api/v1/orgs/:org/projects', ({ db, params }) => {
  const { org } = requireOrg(db, params.org)
  return db.projects.filter((p) => p.organization_id === org.id).map((p) => projectOut(db, p))
})

route('POST', '/api/v1/orgs/:org/projects', ({ db, params, body }) => {
  const { org, user } = requireOrg(db, params.org, 'admin')
  const name = str(body, 'name', { min: 2, max: 100 })
  let slug = slugify(name) || 'project'
  while (db.projects.some((p) => p.organization_id === org.id && p.slug === slug)) slug += '-' + randomHex(2)
  const p = { id: randomId(), organization_id: org.id, name, slug, description: str(body, 'description', { optional: true, max: 500 }), created_at: now() }
  db.projects.push(p)
  audit(db, org.id, user, 'project.created', name)
  return projectOut(db, p)
})

route('GET', '/api/v1/orgs/:org/projects/:project', ({ db, params }) => projectOut(db, requireProject(db, params.project).project))

route('PATCH', '/api/v1/orgs/:org/projects/:project', ({ db, params, body }) => {
  const { project, user } = requireProject(db, params.project, 'admin')
  if (body.name !== undefined) project.name = str(body, 'name', { min: 2, max: 100 })
  if (body.description !== undefined) project.description = str(body, 'description', { optional: true, max: 500 })
  audit(db, project.organization_id, user, 'project.updated', project.name)
  return projectOut(db, project)
})

route('DELETE', '/api/v1/orgs/:org/projects/:project', ({ db, params, body }) => {
  const { project, user } = requireProject(db, params.project, 'admin')
  if (body.confirm !== project.slug) fail(422, 'validation_failed', `Type ${project.slug} to confirm`, { confirm: `Type ${project.slug} to confirm` })
  const svcIds = db.services.filter((s) => s.project_id === project.id).map((s) => s.id)
  db.projects = db.projects.filter((p) => p.id !== project.id)
  db.services = db.services.filter((s) => s.project_id !== project.id)
  db.environments = db.environments.filter((e) => !svcIds.includes(e.service_id))
  db.api_keys = db.api_keys.filter((k) => k.project_id !== project.id)
  db.rules = db.rules.filter((r) => r.project_id !== project.id)
  audit(db, project.organization_id, user, 'project.deleted', project.name)
  return undefined
})

route('GET', '/api/v1/orgs/:org/projects/:project/services', ({ db, params }) => {
  const { project } = requireProject(db, params.project)
  return db.services.filter((s) => s.project_id === project.id).map((s) => serviceOut(db, s))
})

route('POST', '/api/v1/orgs/:org/projects/:project/services', ({ db, params, body }) => {
  const { project, user } = requireProject(db, params.project, 'admin')
  const name = slugify(str(body, 'name', { min: 2, max: 100 }))
  if (!name) fail(422, 'validation_failed', 'Use letters, digits and dashes', { name: 'Invalid name' })
  if (db.services.some((s) => s.project_id === project.id && s.name === name)) fail(409, 'name_taken', `A service named ${name} already exists in this project`, { name: 'Already exists' })
  const language = (LANGUAGES.includes(body.language as Language) ? body.language : 'other') as Language
  const envs = Array.isArray(body.environments) && body.environments.length ? (body.environments as string[]) : ['production']
  const s: StoredService = {
    id: randomId(),
    organization_id: project.organization_id,
    project_id: project.id,
    name,
    slug: name,
    description: str(body, 'description', { optional: true, max: 300 }),
    integration: { language, framework: str(body, 'framework', { optional: true, max: 60 }), ...SDK_FOR[language] },
    created_at: now(),
    traffic_since: null,
  }
  db.services.push(s)
  for (const e of new Set(envs.map((x) => slugify(String(x))).filter(Boolean))) db.environments.push({ id: randomId(), service_id: s.id, name: e, created_at: now() })
  audit(db, project.organization_id, user, 'service.created', name)
  return serviceOut(db, s)
})

route('GET', '/api/v1/orgs/:org/projects/:project/services/:service', ({ db, params }) => serviceOut(db, requireService(db, params.service).service))

route('PATCH', '/api/v1/orgs/:org/projects/:project/services/:service', ({ db, params, body }) => {
  const { service, user } = requireService(db, params.service, 'admin')
  if (body.description !== undefined) service.description = str(body, 'description', { optional: true, max: 300 })
  if (body.language !== undefined) {
    const language = (LANGUAGES.includes(body.language as Language) ? body.language : 'other') as Language
    service.integration = { ...service.integration, language, ...SDK_FOR[language] }
  }
  if (body.framework !== undefined) service.integration.framework = str(body, 'framework', { optional: true, max: 60 })
  audit(db, service.organization_id, user, 'service.updated', service.name)
  return serviceOut(db, service)
})

route('DELETE', '/api/v1/orgs/:org/projects/:project/services/:service', ({ db, params }) => {
  const { service, user } = requireService(db, params.service, 'admin')
  db.services = db.services.filter((s) => s.id !== service.id)
  db.environments = db.environments.filter((e) => e.service_id !== service.id)
  db.api_keys = db.api_keys.filter((k) => k.service_id !== service.id)
  audit(db, service.organization_id, user, 'service.deleted', service.name)
  return undefined
})

route('GET', '/api/v1/orgs/:org/projects/:project/services/:service/environments', ({ db, params }) => db.environments.filter((e) => e.service_id === requireService(db, params.service).service.id))

route('POST', '/api/v1/orgs/:org/projects/:project/services/:service/environments', ({ db, params, body }) => {
  const { service, user } = requireService(db, params.service, 'admin')
  const name = slugify(str(body, 'name', { max: 40 }))
  if (!name) fail(422, 'validation_failed', 'Use letters, digits and dashes', { name: 'Invalid name' })
  if (db.environments.some((e) => e.service_id === service.id && e.name === name)) fail(409, 'name_taken', `${name} already exists`, { name: 'Already exists' })
  const env: Environment = { id: randomId(), service_id: service.id, name, created_at: now() }
  db.environments.push(env)
  audit(db, service.organization_id, user, 'environment.created', `${service.name}/${name}`)
  return env
})

route('DELETE', '/api/v1/orgs/:org/projects/:project/services/:service/environments/:env', ({ db, params }) => {
  const env = db.environments.find((e) => e.id === params.env)
  const { service, user } = requireService(db, env?.service_id, 'admin')
  if (db.api_keys.some((k) => k.environment_id === env!.id && !k.revoked_at)) fail(409, 'in_use', 'Revoke the active API keys for this environment first')
  db.environments = db.environments.filter((e) => e !== env)
  audit(db, service.organization_id, user, 'environment.deleted', `${service.name}/${env!.name}`)
  return undefined
})

async function mintKey(d: DB, service: StoredService, env: Environment, name: string, kind: ApiKey['kind'], origins: string[], actor: StoredUser): Promise<CreatedApiKey> {
  const secret = (kind === 'public' ? 'of_pub_' : 'of_live_') + randomHex(24)
  const k = {
    id: randomId(),
    organization_id: service.organization_id,
    project_id: service.project_id,
    service_id: service.id,
    environment_id: env.id,
    environment: env.name,
    name,
    kind,
    prefix: secret.slice(0, kind === 'public' ? 13 : 14),
    allowed_origins: origins,
    created_by: actor.name,
    created_at: now(),
    last_used_at: null,
    revoked_at: null,
    hash: await sha256Hex(secret),
  }
  d.api_keys.push(k)
  return { api_key: keyOut(k), secret }
}

route('GET', '/api/v1/orgs/:org/projects/:project/api-keys', ({ db, params, query }) => {
  const { project } = requireProject(db, params.project)
  return db.api_keys.filter((k) => k.project_id === project.id && (!query.service || k.service_id === query.service)).map(keyOut)
})

route('POST', '/api/v1/orgs/:org/projects/:project/services/:service/api-keys', async ({ db, params, body }) => {
  const { service, user } = requireService(db, params.service, 'admin')
  const env = db.environments.find((e) => e.id === body.environment_id && e.service_id === service.id)
  if (!env) fail(422, 'validation_failed', 'Choose an environment', { environment_id: 'Required' })
  const kind = body.kind === 'public' ? 'public' : 'secret'
  const origins = Array.isArray(body.allowed_origins) ? (body.allowed_origins as string[]).map((o) => o.trim()).filter(Boolean) : []
  if (kind === 'public' && !origins.length) fail(422, 'validation_failed', 'Public keys need at least one allowed origin', { allowed_origins: 'Required for public keys' })
  for (const o of origins) if (!/^https?:\/\/[^/\s]+$/.test(o)) fail(422, 'validation_failed', `${o} is not an origin like https://app.example.com`, { allowed_origins: 'Invalid origin' })
  const name = str(body, 'name', { optional: true, max: 80 }) || `${service.name} ${env!.name}`
  const created = await mintKey(db, service, env!, name, kind, origins, user)
  audit(db, service.organization_id, user, 'api_key.created', name)
  return created
})

route('POST', '/api/v1/orgs/:org/projects/:project/api-keys/:key/revoke', ({ db, params }) => {
  const k = db.api_keys.find((x) => x.id === params.key)
  const { user } = requireService(db, k?.service_id, 'admin')
  if (!k!.revoked_at) k!.revoked_at = now()
  audit(db, k!.organization_id, user, 'api_key.revoked', k!.name)
  return keyOut(k!)
})

route('POST', '/api/v1/orgs/:org/projects/:project/api-keys/:key/rotate', async ({ db, params }) => {
  const k = db.api_keys.find((x) => x.id === params.key)
  const { service, user } = requireService(db, k?.service_id, 'admin')
  if (k!.revoked_at) fail(409, 'revoked', 'This key is already revoked')
  const env = db.environments.find((e) => e.id === k!.environment_id)!
  const created = await mintKey(db, service, env, k!.name, k!.kind, k!.allowed_origins, user)
  k!.revoked_at = now()
  k!.name = `${k!.name} (rotated)`
  audit(db, k!.organization_id, user, 'api_key.rotated', created.api_key.name)
  return created
})

// Stand-ins for SDK traffic so the onboarding flow can be completed without an app.
route('POST', '/api/v1/orgs/:org/projects/:project/services/:service/test-event', ({ db, params, body }) => {
  const { service } = requireService(db, params.service, 'member')
  const env = typeof body.environment === 'string' && body.environment ? body.environment : db.environments.find((e) => e.service_id === service.id)?.name ?? 'production'
  const ts = now()
  db.test_events.push(
    { id: randomId(), project_id: service.project_id, service_id: service.id, environment: env, kind: 'log', timestamp: ts, message: `Test log from ${service.name}` },
    { id: randomId(), project_id: service.project_id, service_id: service.id, environment: env, kind: 'error', timestamp: ts, message: `Test error from ${service.name}` },
  )
  if (db.test_events.length > 500) db.test_events.splice(0, db.test_events.length - 500)
  return { accepted: 2 }
})

route('POST', '/api/v1/orgs/:org/projects/:project/services/:service/sample-traffic', ({ db, params, body }) => {
  const { service } = requireService(db, params.service, 'admin')
  service.traffic_since = body.enabled ? (service.traffic_since ?? new Date(Date.now() - 6 * 3_600_000).toISOString()) : null
  return serviceOut(db, service)
})

// ------------------------------------------------------------------ telemetry queries

function sevs(q: Record<string, string>): LogSeverity[] {
  return list(q, 'severity').filter((s): s is LogSeverity => ['debug', 'info', 'warn', 'error', 'fatal'].includes(s))
}

route('GET', '/api/v1/orgs/:org/projects/:project/logs', ({ db, params, query }) => {
  requireProject(db, params.project)
  const f = { ...filters(query), severities: sevs(query), q: query.q ?? '', trace_id: query.trace_id ?? '', span_id: query.span_id ?? '' }
  return queryLogs(ctxFor(db, params.project), f, query.cursor || null, limitOf(query, 100))
})

route('GET', '/api/v1/orgs/:org/projects/:project/logs/histogram', ({ db, params, query }) => {
  requireProject(db, params.project)
  const f = { ...filters(query), severities: sevs(query), q: '', trace_id: '', span_id: '' }
  return logHistogram(ctxFor(db, params.project), f)
})

route('GET', '/api/v1/orgs/:org/projects/:project/errors', ({ db, params, query }) => {
  requireProject(db, params.project)
  const sort = (['last_seen', 'first_seen', 'count'] as const).find((s) => s === query.sort) ?? 'last_seen'
  const f = { ...filters(query), status: list(query, 'status'), q: query.q ?? '', sort }
  return queryIssues(ctxFor(db, params.project), f, Number(query.cursor) || 0, limitOf(query, 50))
})

route('GET', '/api/v1/orgs/:org/projects/:project/errors/:issue', ({ db, params, query }) => {
  requireProject(db, params.project)
  return getIssue(ctxFor(db, params.project), params.issue, filters(query)) ?? fail(404, 'not_found', 'Error not found')
})

route('PUT', '/api/v1/orgs/:org/projects/:project/issues/:fingerprint', ({ db, params, body }) => {
  const { user, project } = requireProject(db, params.project, 'member')
  const ctx = ctxFor(db, project.id)
  if (!issueExists(ctx, params.fingerprint)) fail(404, 'not_found', 'Error not found')
  if (!['unresolved', 'resolved', 'ignored'].includes(String(body.status))) fail(422, 'validation_failed', 'Unknown status', { status: 'choose unresolved, resolved or ignored' })
  const assignee = (body.assignee_id as string | null | undefined) ?? null
  if (assignee && !db.members.some((m) => m.organization_id === project.organization_id && m.user_id === assignee))
    fail(422, 'validation_failed', 'Assignee must be a member of the organization', { assignee_id: 'not a member' })
  db.issue_state[params.fingerprint] = { status: body.status as IssueStatus, assignee_id: assignee }
  audit(db, project.organization_id, user, 'issue.updated', `${params.fingerprint.slice(0, 8)} → ${body.status}`)
  return { fingerprint: params.fingerprint, status: body.status, assignee_id: assignee, updated_by: user.id, updated_at: now() }
})

route('GET', '/api/v1/orgs/:org/projects/:project/errors/:issue/events', ({ db, params, query }) => {
  requireProject(db, params.project)
  const f = { ...filters({ ...query, from: query.from || String(Date.now() - 7 * 86_400_000) }) }
  return issueEvents(ctxFor(db, params.project), params.issue, f, query.cursor || null, limitOf(query, 20, 100))
})

route('GET', '/api/v1/orgs/:org/projects/:project/events/:event', ({ db, params }) => {
  requireProject(db, params.project)
  return getEvent(ctxFor(db, params.project), params.event) ?? fail(404, 'not_found', 'Event not found')
})

route('GET', '/api/v1/orgs/:org/projects/:project/traces', ({ db, params, query }) => {
  requireProject(db, params.project)
  const status = query.status === 'error' || query.status === 'ok' ? query.status : ''
  const f = { ...filters(query), status: status as '' | 'ok' | 'error', min_duration: Number(query.min_duration) || 0, q: (query.q ?? '').trim() }
  return queryTraces(ctxFor(db, params.project), f, query.cursor || null, limitOf(query, 50))
})

route('GET', '/api/v1/orgs/:org/projects/:project/traces/:trace', ({ db, params }) => {
  requireProject(db, params.project)
  return getTrace(ctxFor(db, params.project), params.trace) ?? fail(404, 'not_found', 'Trace not found. It may be outside the retention period or belong to another project.')
})

route('GET', '/api/v1/orgs/:org/projects/:project/metrics', ({ db, params, query }) => {
  requireProject(db, params.project)
  return metrics(ctxFor(db, params.project), filters(query))
})

route('GET', '/api/v1/orgs/:org/projects/:project/overview', ({ db, params, query }) => {
  const { project } = requireProject(db, params.project)
  const f = filters(query)
  const ctx = ctxFor(db, project.id)
  const rules = db.rules.filter((r) => r.project_id === project.id)
  return overview(ctx, f, alertHistory(ctx.model, rules, f.to - 7 * 86_400_000, f.to))
})

route('GET', '/api/v1/orgs/:org/usage', ({ db, params, query }): UsageResponse => {
  const { org } = requireOrg(db, params.org)
  const days = Math.min(31, Math.max(1, Number(query.days) || 14))
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const models = db.projects.filter((p) => p.organization_id === org.id).map((p) => modelFor(db, p.id))
  const out: UsageResponse['days'] = []
  for (let i = days - 1; i >= 0; i--) {
    const start = today.getTime() - i * 86_400_000
    const day = { date: new Date(start).toISOString().slice(0, 10), logs: 0, errors: 0, spans: 0, metrics: 0 }
    for (const m of models) {
      const u = usageForDay(m, start)
      day.logs += u.logs
      day.errors += u.errors
      day.spans += u.spans
      day.metrics += u.metrics
    }
    out.push(day)
  }
  const totals = out.reduce((a, d) => ({ logs: a.logs + d.logs, errors: a.errors + d.errors, spans: a.spans + d.spans, metrics: a.metrics + d.metrics }), { logs: 0, errors: 0, spans: 0, metrics: 0 })
  return { days: out, totals }
})

// ------------------------------------------------------------------ alerts

function ruleOut(d: DB, r: AlertRule): AlertRule {
  const hist = alertHistory(modelFor(d, r.project_id), [r], Date.now() - 86_400_000, Date.now() + 1)
  return { ...r, state: hist.some((e) => e.state === 'firing') ? 'firing' : 'ok' }
}

function ruleInput(d: DB, body: Record<string, unknown>, projectId: string, orgId: string): Omit<AlertRule, 'id' | 'project_id' | 'created_at' | 'state'> {
  const type = body.type as AlertRule['type']
  if (!['error_rate', 'latency', 'critical_error', 'availability'].includes(type)) fail(422, 'validation_failed', 'Choose a rule type', { type: 'Required' })
  const threshold = Number(body.threshold)
  if (!Number.isFinite(threshold) || threshold <= 0) fail(422, 'validation_failed', 'Threshold must be a positive number', { threshold: 'Must be positive' })
  const window = Number(body.window_minutes)
  if (!Number.isFinite(window) || window < 1 || window > 1440) fail(422, 'validation_failed', 'Window must be between 1 and 1440 minutes', { window_minutes: '1 to 1440' })
  const serviceId = (body.service_id as string) || null
  if (serviceId && !d.services.some((s) => s.id === serviceId && s.project_id === projectId)) fail(422, 'validation_failed', 'Unknown service')
  const dests = Array.isArray(body.destination_ids) ? (body.destination_ids as string[]) : []
  for (const id of dests) if (!d.destinations.some((x) => x.id === id && x.organization_id === orgId)) fail(422, 'validation_failed', 'Unknown notification destination')
  return {
    name: str(body, 'name', { min: 2, max: 120 }),
    type,
    service_id: serviceId,
    environment: (body.environment as string) || null,
    threshold,
    window_minutes: Math.round(window),
    severity: body.severity === 'warning' ? 'warning' : 'critical',
    destination_ids: dests,
    enabled: body.enabled !== false,
  }
}

route('GET', '/api/v1/orgs/:org/projects/:project/alert-rules', ({ db, params }) => {
  const { project } = requireProject(db, params.project)
  return db.rules.filter((r) => r.project_id === project.id).map((r) => ruleOut(db, r))
})

route('POST', '/api/v1/orgs/:org/projects/:project/alert-rules', ({ db, params, body }) => {
  const { project, user } = requireProject(db, params.project, 'member')
  const r: AlertRule = { id: randomId(), project_id: project.id, created_at: now(), state: 'ok', ...ruleInput(db, body, project.id, project.organization_id) }
  db.rules.push(r)
  audit(db, project.organization_id, user, 'alert_rule.created', r.name)
  return ruleOut(db, r)
})

route('PATCH', '/api/v1/orgs/:org/projects/:project/alert-rules/:rule', ({ db, params, body }) => {
  const r = db.rules.find((x) => x.id === params.rule)
  const { project, user } = requireProject(db, r?.project_id, 'member')
  if (Object.keys(body).length === 1 && typeof body.enabled === 'boolean') r!.enabled = body.enabled
  else Object.assign(r!, ruleInput(db, { ...r, ...body }, project.id, project.organization_id))
  audit(db, project.organization_id, user, 'alert_rule.updated', r!.name)
  return ruleOut(db, r!)
})

route('DELETE', '/api/v1/orgs/:org/projects/:project/alert-rules/:rule', ({ db, params }) => {
  const r = db.rules.find((x) => x.id === params.rule)
  const { project, user } = requireProject(db, r?.project_id, 'member')
  db.rules = db.rules.filter((x) => x !== r)
  audit(db, project.organization_id, user, 'alert_rule.deleted', r!.name)
  return undefined
})

route('GET', '/api/v1/orgs/:org/projects/:project/alerts/history', ({ db, params, query }) => {
  const { project } = requireProject(db, params.project)
  const f = filters(query)
  return alertHistory(modelFor(db, project.id), db.rules.filter((r) => r.project_id === project.id), f.from, f.to)
})

route('GET', '/api/v1/orgs/:org/destinations', ({ db, params }) => {
  const { org } = requireOrg(db, params.org)
  return db.destinations.filter((d) => d.organization_id === org.id)
})

route('POST', '/api/v1/orgs/:org/destinations', ({ db, params, body }) => {
  const { org, user } = requireOrg(db, params.org, 'admin')
  const type = body.type as DestinationType
  if (!['email', 'slack', 'webhook', 'pagerduty'].includes(type)) fail(422, 'validation_failed', 'Choose a destination type', { type: 'Required' })
  const target = str(body, 'target', { max: 500 })
  if (type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) fail(422, 'validation_failed', 'Enter a valid email address', { target: 'Invalid email' })
  if ((type === 'slack' || type === 'webhook') && !/^https:\/\//.test(target)) fail(422, 'validation_failed', 'Use an https:// URL', { target: 'Must start with https://' })
  const dest: NotificationDestination = { id: randomId(), organization_id: org.id, type, name: str(body, 'name', { max: 80 }), target, created_at: now() }
  db.destinations.push(dest)
  audit(db, org.id, user, 'destination.created', dest.name)
  return dest
})

route('DELETE', '/api/v1/orgs/:org/destinations/:id', ({ db, params }) => {
  const dest = db.destinations.find((x) => x.id === params.id && x.organization_id === params.org)
  const { org, user } = requireOrg(db, dest?.organization_id, 'admin')
  db.destinations = db.destinations.filter((x) => x !== dest)
  for (const r of db.rules) r.destination_ids = r.destination_ids.filter((id) => id !== dest!.id)
  audit(db, org.id, user, 'destination.deleted', dest!.name)
  return undefined
})

route('POST', '/api/v1/orgs/:org/destinations/:id/test', ({ db, params }) => {
  const dest = db.destinations.find((x) => x.id === params.id && x.organization_id === params.org)
  requireOrg(db, dest?.organization_id, 'member')
  if (dest!.type === 'email') sendMail(db, dest!.target, '[ObserveFlow] Test notification', '/alerts')
  return { delivered: true }
})

// ------------------------------------------------------------------ transport

const MUTATING = new Set(['POST', 'PATCH', 'PUT', 'DELETE'])

function normalizeQuery(q?: Query): Record<string, string> {
  const out: Record<string, string> = {}
  if (!q) return out
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === '') continue
    out[k] = Array.isArray(v) ? v.join(',') : String(v)
  }
  return out
}

/** The URL's nesting must be real: the project in the org, the service in the project, and so on. */
function checkNesting(d: DB, params: Params) {
  const p = params.project ? d.projects.find((x) => x.id === params.project) : undefined
  if (params.project && (!p || p.organization_id !== params.org)) fail(404, 'not_found', 'Project not found')
  const svc = params.service ? d.services.find((x) => x.id === params.service) : undefined
  if (params.service && (!svc || svc.project_id !== params.project)) fail(404, 'not_found', 'Service not found')
  const env = params.env ? d.environments.find((x) => x.id === params.env) : undefined
  if (params.env && (!env || env.service_id !== params.service)) fail(404, 'not_found', 'Environment not found')
  const key = params.key ? d.api_keys.find((x) => x.id === params.key) : undefined
  if (params.key && (!key || key.project_id !== params.project)) fail(404, 'not_found', 'API key not found')
  const rule = params.rule ? d.rules.find((x) => x.id === params.rule) : undefined
  if (params.rule && (!rule || rule.project_id !== params.project)) fail(404, 'not_found', 'Alert rule not found')
}

export async function mockTransport(method: string, path: string, opts: RequestOptions): Promise<unknown> {
  const [pathname, search] = path.split('?')
  const query = { ...Object.fromEntries(new URLSearchParams(search ?? '')), ...normalizeQuery(opts.query) }
  // Simulated network latency, so loading states are visible.
  await new Promise((r) => setTimeout(r, 90 + Math.random() * 160))
  if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  for (const r of routes) {
    if (r.method !== method) continue
    const m = r.re.exec(pathname)
    if (!m) continue
    const params: Params = {}
    r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])))
    const d = db()
    const body = (opts.body ?? {}) as Record<string, unknown>
    checkNesting(d, params)
    const result = await r.handler({ params, query, body, db: d })
    if (MUTATING.has(method)) saveDB()
    if (result === undefined) return undefined
    // Lists come wrapped, as the real API returns them (dev helpers excepted).
    const wrapped = Array.isArray(result) && !pathname.startsWith('/api/v1/dev/') ? { items: result } : result
    return structuredClone(wrapped)
  }
  throw new ApiError(404, 'not_found', `No route for ${method} ${pathname}`)
}
