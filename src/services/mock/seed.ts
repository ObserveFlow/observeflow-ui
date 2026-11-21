import type { AlertRule, Environment, Language, NotificationDestination } from '@/types/api'
import { DB_VERSION, emptyDB, type DB, type StoredApiKey, type StoredService } from './db'
import { stableId } from './rng'

export const DEMO_EMAIL = 'admin@example.com'
export const DEMO_PASSWORD = 'observeflow'
/** SHA-256 of DEMO_PASSWORD; the mock hashes passwords with plain SHA-256. */
const DEMO_PASSWORD_HASH = '9df067e3e17370717517c982393fce55b43d842babd66660da1b88f6bc34e95b'

const DAY = 86_400_000

export const SDK_FOR: Record<Language, { sdk_name: string; sdk_version: string }> = {
  go: { sdk_name: 'observeflow-go', sdk_version: '0.1.0' },
  javascript: { sdk_name: 'observeflow-js', sdk_version: '0.1.0' },
  react: { sdk_name: 'observeflow-react', sdk_version: '0.1.0' },
  node: { sdk_name: 'observeflow-node', sdk_version: '0.1.0' },
  python: { sdk_name: 'observeflow-python', sdk_version: '0.1.0' },
  php: { sdk_name: 'observeflow-php', sdk_version: '0.1.0' },
  java: { sdk_name: 'observeflow-java', sdk_version: '0.1.0' },
  other: { sdk_name: 'custom', sdk_version: '' },
}

/** An uninitialized install: the first visit goes through first-admin setup. */
export function freshInstall(): DB {
  const db = emptyDB()
  db.public_signup = false
  return db
}

/** A demo install with one organization, two projects and sample traffic. */
export function demoInstall(now = Date.now()): DB {
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString()
  const db = emptyDB()
  db.version = DB_VERSION
  db.initialized = true
  db.public_signup = true

  const people = [
    { key: 'admin', name: 'Alex Morgan', email: DEMO_EMAIL, role: 'owner' as const },
    { key: 'priya', name: 'Priya Natarajan', email: 'priya@example.com', role: 'admin' as const },
    { key: 'sam', name: 'Sam Okafor', email: 'sam@example.com', role: 'member' as const },
    { key: 'lena', name: 'Lena Fischer', email: 'lena@example.com', role: 'viewer' as const },
  ]
  const orgId = stableId('org:acme')
  db.orgs.push({
    id: orgId,
    name: 'Acme Corp',
    slug: 'acme',
    created_at: iso(120 * DAY),
    settings: {
      require_email_verification: true,
      session_timeout_minutes: 720,
      allowed_email_domains: [],
      default_member_role: 'member',
    },
  })
  for (const p of people) {
    const id = stableId('user:' + p.key)
    db.users.push({
      id,
      email: p.email,
      name: p.name,
      email_verified: true,
      created_at: iso(110 * DAY),
      password_hash: DEMO_PASSWORD_HASH,
    })
    db.members.push({ id: stableId('member:' + p.key), organization_id: orgId, user_id: id, role: p.role, joined_at: iso(100 * DAY) })
  }
  db.invitations.push({
    id: stableId('invite:1'),
    organization_id: orgId,
    email: 'jordan@example.com',
    role: 'member',
    status: 'pending',
    invited_by: 'Alex Morgan',
    created_at: iso(2 * DAY),
    expires_at: iso(-5 * DAY),
    token: 'demo-invite-token',
  })

  const platformId = stableId('project:platform')
  const marketingId = stableId('project:marketing')
  db.projects.push(
    {
      id: platformId,
      organization_id: orgId,
      name: 'Acme Platform',
      slug: 'acme-platform',
      description: 'Booking platform: web app, API, background workers and pricing models.',
      created_at: iso(90 * DAY),
    },
    {
      id: marketingId,
      organization_id: orgId,
      name: 'Marketing Site',
      slug: 'marketing-site',
      description: 'Public website and lead capture.',
      created_at: iso(30 * DAY),
    },
  )

  const services: Array<{ key: string; project: string; name: string; desc: string; language: Language; framework: string; envs: string[]; traffic: boolean }> = [
    { key: 'api', project: platformId, name: 'booking-api', desc: 'Public REST API', language: 'go', framework: 'gin', envs: ['production', 'staging'], traffic: true },
    { key: 'web', project: platformId, name: 'web-app', desc: 'Customer-facing React app', language: 'react', framework: 'vite', envs: ['production', 'staging'], traffic: true },
    { key: 'worker', project: platformId, name: 'notification-worker', desc: 'Emails, SMS and webhooks', language: 'node', framework: 'bullmq', envs: ['production', 'staging'], traffic: true },
    { key: 'ml', project: platformId, name: 'pricing-service', desc: 'Dynamic pricing model', language: 'python', framework: 'fastapi', envs: ['production'], traffic: true },
    { key: 'site', project: marketingId, name: 'marketing-web', desc: 'Next.js marketing site', language: 'javascript', framework: 'next.js', envs: ['production'], traffic: true },
    { key: 'leads', project: marketingId, name: 'lead-capture', desc: 'Form submissions API', language: 'php', framework: 'laravel', envs: ['production'], traffic: true },
  ]
  for (const s of services) {
    const id = stableId('service:' + s.key)
    const svc: StoredService = {
      id,
      organization_id: orgId,
      project_id: s.project,
      name: s.name,
      slug: s.name,
      description: s.desc,
      integration: { language: s.language, framework: s.framework, ...SDK_FOR[s.language] },
      created_at: iso(85 * DAY),
      traffic_since: s.traffic ? iso(60 * DAY) : null,
    }
    db.services.push(svc)
    for (const e of s.envs) {
      const env: Environment = { id: stableId(`env:${s.key}:${e}`), service_id: id, name: e, created_at: iso(85 * DAY) }
      db.environments.push(env)
      const key: StoredApiKey = {
        id: stableId(`key:${s.key}:${e}`),
        organization_id: orgId,
        project_id: s.project,
        service_id: id,
        environment_id: env.id,
        environment: e,
        name: `${s.name} ${e}`,
        kind: s.language === 'react' || s.language === 'javascript' ? 'public' : 'secret',
        prefix: (s.language === 'react' || s.language === 'javascript' ? 'of_pub_' : 'of_live_') + stableId(s.key + e).slice(0, 6),
        allowed_origins: s.language === 'react' ? ['https://app.acme.example'] : s.language === 'javascript' ? ['https://acme.example'] : [],
        created_by: 'Alex Morgan',
        created_at: iso(80 * DAY),
        last_used_at: iso(e === 'production' ? 20_000 : 3_600_000),
        revoked_at: null,
        hash: stableId('hash' + s.key + e),
      }
      db.api_keys.push(key)
    }
  }
  // A revoked key, to show what rotation leaves behind.
  db.api_keys.push({
    ...db.api_keys[0],
    id: stableId('key:api:old'),
    name: 'booking-api production (rotated)',
    prefix: 'of_live_9f2c1a',
    created_at: iso(150 * DAY),
    last_used_at: iso(81 * DAY),
    revoked_at: iso(80 * DAY),
    hash: stableId('hash-old'),
  })

  const dest: NotificationDestination[] = [
    { id: stableId('dest:email'), organization_id: orgId, type: 'email', name: 'On-call email', target: 'oncall@example.com', created_at: iso(60 * DAY) },
    { id: stableId('dest:slack'), organization_id: orgId, type: 'slack', name: '#platform-alerts', target: 'https://hooks.slack.com/services/T000/B000/XXXX', created_at: iso(60 * DAY) },
    { id: stableId('dest:webhook'), organization_id: orgId, type: 'webhook', name: 'Incident webhook', target: 'https://incidents.example.com/hooks/observeflow', created_at: iso(20 * DAY) },
  ]
  db.destinations.push(...dest)

  const rule = (key: string, r: Omit<AlertRule, 'id' | 'project_id' | 'created_at' | 'state'>): AlertRule => ({
    id: stableId('rule:' + key),
    project_id: platformId,
    created_at: iso(40 * DAY),
    state: 'ok',
    ...r,
  })
  db.rules.push(
    rule('api-errors', { name: 'booking-api error rate above 2%', type: 'error_rate', service_id: stableId('service:api'), environment: 'production', threshold: 2, window_minutes: 5, severity: 'critical', destination_ids: [dest[0].id, dest[1].id], enabled: true }),
    rule('api-latency', { name: 'booking-api p95 latency above 800 ms', type: 'latency', service_id: stableId('service:api'), environment: 'production', threshold: 800, window_minutes: 10, severity: 'warning', destination_ids: [dest[1].id], enabled: true }),
    rule('critical', { name: 'Any unhandled crash', type: 'critical_error', service_id: null, environment: 'production', threshold: 1, window_minutes: 1, severity: 'critical', destination_ids: [dest[0].id, dest[2].id], enabled: true }),
    rule('worker-down', { name: 'notification-worker silent for 10 minutes', type: 'availability', service_id: stableId('service:worker'), environment: 'production', threshold: 10, window_minutes: 10, severity: 'critical', destination_ids: [dest[0].id], enabled: true }),
    rule('pricing-latency', { name: 'pricing-service p95 above 1.5 s', type: 'latency', service_id: stableId('service:ml'), environment: 'production', threshold: 1500, window_minutes: 15, severity: 'warning', destination_ids: [dest[1].id], enabled: false }),
  )

  const audit: Array<[string, string, string, number]> = [
    ['Alex Morgan', 'organization.created', 'Acme Corp', 120 * DAY],
    ['Alex Morgan', 'project.created', 'Acme Platform', 90 * DAY],
    ['Alex Morgan', 'api_key.revoked', 'booking-api production (rotated)', 80 * DAY],
    ['Priya Natarajan', 'alert_rule.created', 'booking-api error rate above 2%', 40 * DAY],
    ['Alex Morgan', 'project.created', 'Marketing Site', 30 * DAY],
    ['Priya Natarajan', 'member.role_changed', 'sam@example.com → member', 10 * DAY],
    ['Alex Morgan', 'invitation.created', 'jordan@example.com', 2 * DAY],
  ]
  audit.forEach(([actor, action, target, ago], i) =>
    db.audit.push({ id: stableId('audit:' + i), organization_id: orgId, actor, action, target, created_at: iso(ago), ip: '10.0.4.' + (12 + i) }),
  )
  db.audit.reverse()
  return db
}
