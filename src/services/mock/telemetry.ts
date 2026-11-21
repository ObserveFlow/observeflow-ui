import type { Language, LogEntry, LogSeverity, Span, StackFrame } from '@/types/api'
import { gaussian, hash32, hex, logNormal, mulberry32, pick, poisson, stableId, weighted } from './rng'

// Deterministic synthetic telemetry for the mock backend.
//
// Time is divided into one-minute slots. For each (project, slot) a seeded RNG
// produces lightweight "seeds" (which traces happened, how long they took,
// whether they failed, how many background logs and errors each service
// emitted). Seeds are cheap, so counts and charts over seven days are exact.
// Full objects (spans, log lines, error events) are only built for the items a
// page actually shows, and every id encodes its slot, so any item can be
// rebuilt from its id alone. Nothing here is stored.

export const SLOT_MS = 60_000
/** Session start; spikes and "new" issues are positioned relative to it. */
export const SESSION_START = Date.now()
const DAY = 86_400_000

export interface SvcInfo {
  id: string
  name: string
  language: Language
  envs: string[]
  since: number
  frontend: boolean
}

interface Route {
  method: string
  path: string
  weight: number
  baseMs: number
  /** Indexes into ProjectModel.services, in call order (root first). */
  chain: number[]
  db: string
  external: string | null
  /** Index in chain that does async work via a queue, or -1. */
  queueAt: number
}

export interface IssueTemplate {
  id: string
  key: string
  svc: number
  error_type: string
  message: string
  stack: StackFrame[]
  causes: Array<{ error_type: string; message: string; stack: StackFrame[] }>
  unhandled: boolean
  /** Expected background occurrences per minute (production, normal load). */
  rate: number
  /** Relative weight when a failing trace in this service picks an issue. */
  traceWeight: number
  firstSeen: number
  spike: { center: number; width: number; mult: number } | null
  culprit: string
}

export interface ProjectModel {
  id: string
  tag: string
  services: SvcInfo[]
  routes: Route[]
  issues: IssueTemplate[]
}

export interface TraceSeed {
  idx: number
  route: number
  env: string
  offset: number
  duration: number
  error: boolean
  /** Index into chain of the failing service, -1 when ok. */
  errorAt: number
  issue: number
  /** Services that took part (some are dropped in staging when they lack it). */
  chain: number[]
}

export interface SlotSeeds {
  slot: number
  traces: TraceSeed[]
  /** [svc][severity] background log counts. */
  bgLogs: Array<Record<LogSeverity, number>>
  /** Background error occurrences: [issue index, env, offset ms]. */
  bgErrors: Array<[number, string, number]>
}

const SEVERITIES: LogSeverity[] = ['debug', 'info', 'warn', 'error', 'fatal']

// ---------------------------------------------------------------- model

export function projectTag(projectId: string): string {
  return hex(hash32(projectId), 8) + hex(hash32(projectId + 'x'), 8) + hex(hash32(projectId + 'y'), 4)
}

const ROUTE_SETS = {
  booking: [
    ['GET', '/api/bookings', 30, 110, 'mongodb.find bookings'],
    ['GET', '/api/availability', 25, 80, 'mongodb.aggregate slots'],
    ['POST', '/api/bookings', 10, 240, 'mongodb.insert bookings'],
    ['GET', '/api/customers/:id', 15, 55, 'mongodb.findOne customers'],
    ['PUT', '/api/bookings/:id', 6, 170, 'mongodb.update bookings'],
    ['POST', '/api/payments', 6, 380, 'mongodb.insert payments'],
    ['GET', '/api/quotes', 8, 320, 'mongodb.find rates'],
  ],
  content: [
    ['GET', '/', 35, 90, 'cache.get page:/'],
    ['GET', '/pricing', 20, 110, 'cache.get page:/pricing'],
    ['GET', '/blog/:slug', 20, 140, 'mysql.select posts'],
    ['POST', '/api/leads', 8, 260, 'mysql.insert leads'],
    ['POST', '/api/newsletter', 5, 180, 'mysql.insert subscribers'],
  ],
  commerce: [
    ['GET', '/api/products', 30, 95, 'db.select products'],
    ['GET', '/api/cart', 20, 60, 'redis.get cart'],
    ['POST', '/api/cart/items', 12, 120, 'redis.set cart'],
    ['POST', '/api/orders', 8, 310, 'db.insert orders'],
    ['GET', '/api/orders/:id', 10, 70, 'db.select orders'],
  ],
} as const

export function buildModel(project: { id: string; name: string; description: string }, services: SvcInfo[]): ProjectModel {
  const tag = projectTag(project.id)
  const text = (project.name + ' ' + project.description).toLowerCase()
  const set = /book/.test(text) ? ROUTE_SETS.booking : /market|site|blog|content/.test(text) ? ROUTE_SETS.content : ROUTE_SETS.commerce
  const fronts = services.map((s, i) => [s, i] as const).filter(([s]) => s.frontend).map(([, i]) => i)
  const backs = services.map((s, i) => [s, i] as const).filter(([s]) => !s.frontend).map(([, i]) => i)
  const routes: Route[] = []
  if (services.length) {
    set.forEach(([method, path, weight, baseMs, db], ri) => {
      const chain: number[] = []
      if (fronts.length) chain.push(fronts[ri % fronts.length])
      if (backs.length) chain.push(backs[0])
      // Some routes fan out to a second backend (queue worker, model service...).
      if (backs.length > 1 && (method !== 'GET' || ri % 3 === 2)) chain.push(backs[1 + (ri % (backs.length - 1))])
      const external = path.includes('payments') ? 'api.stripe.com' : path.includes('leads') ? 'api.hubspot.com' : null
      const second = chain.length > (fronts.length ? 2 : 1) ? chain.length - 1 : -1
      const queueAt = second > 0 && method === 'POST' ? second : -1
      routes.push({ method, path, weight, baseMs, chain, db, external, queueAt })
    })
  }
  const issues: IssueTemplate[] = []
  services.forEach((svc, si) => {
    for (const t of issueTemplates(svc)) {
      issues.push({
        ...t,
        id: stableId(`issue:${project.id}:${svc.id}:${t.key}`),
        svc: si,
        firstSeen: Math.max(svc.since, SESSION_START - t.firstSeenAgo),
        spike: t.spike ? { center: SESSION_START - t.spike.agoMin * SLOT_MS, width: t.spike.widthMin * SLOT_MS, mult: t.spike.mult } : null,
        culprit: (t.stack.find((f) => f.in_project) ?? t.stack[0])?.function ?? '',
      })
    }
  })
  return { id: project.id, tag, services, routes, issues }
}

// ---------------------------------------------------------------- seeds

function load(t: number): number {
  const d = new Date(t)
  const hour = d.getHours() + d.getMinutes() / 60
  const weekday = d.getDay() === 0 || d.getDay() === 6 ? 0.65 : 1
  return weekday * (1 + 0.55 * Math.sin(((hour - 9) / 24) * 2 * Math.PI))
}

function spikeFactor(spike: IssueTemplate['spike'], t: number): number {
  if (!spike) return 1
  const d = Math.abs(t - spike.center)
  return d > spike.width ? 1 : 1 + (spike.mult - 1) * (1 - d / spike.width)
}

const seedCache = new Map<string, SlotSeeds>()

export function slotSeeds(m: ProjectModel, slot: number): SlotSeeds {
  const key = m.tag + ':' + slot + ':' + m.services.length
  const hit = seedCache.get(key)
  if (hit) return hit
  const t0 = slot * SLOT_MS
  const r = mulberry32(hash32(m.tag + ':' + slot))
  const lf = load(t0)
  const active = (i: number) => m.services[i].since <= t0
  const traces: TraceSeed[] = []

  const routeWeights = m.routes.map((rt, i) => [i, rt.weight] as const)
  const n = m.routes.length ? poisson(r, 6.5 * lf) : 0
  for (let idx = 0; idx < n; idx++) {
    const ri = weighted(r, routeWeights)
    const rt = m.routes[ri]
    const rootSvc = m.services[rt.chain[0]]
    const env = rootSvc.envs.includes('staging') && r() < 0.12 ? 'staging' : rootSvc.envs[0] ?? 'production'
    let chain = rt.chain.filter((i) => active(i) && m.services[i].envs.includes(env))
    // About 30% of requests reach the API directly (mobile apps, webhooks, scripts).
    const direct = rootSvc.frontend && chain.length > 1 && r() < 0.3
    if (direct) chain = chain.slice(1)
    const offset = Math.floor(r() * SLOT_MS)
    if (!chain.length || (!direct && chain[0] !== rt.chain[0])) {
      r()
      r()
      r()
      continue
    }
    let duration = logNormal(r, rt.baseMs * (0.85 + 0.3 * lf), 0.45)
    // Errors: base 1.6%, more in staging, plus any active spike on that service's issues.
    let errorAt = -1
    let issue = -1
    const candidates = m.issues.map((it, i) => [it, i] as const).filter(([it]) => chain.includes(it.svc) && it.traceWeight > 0 && it.firstSeen <= t0)
    let p = env === 'staging' ? 0.04 : 0.016
    let spikeBoost = 1
    for (const [it] of candidates) spikeBoost = Math.max(spikeBoost, spikeFactor(it.spike, t0))
    p *= spikeBoost
    if (candidates.length && r() < p) {
      const weightedCands = candidates.map(([it, i]) => [i, it.traceWeight * spikeFactor(it.spike, t0)] as const)
      issue = weighted(r, weightedCands)
      errorAt = chain.indexOf(m.issues[issue].svc)
      if (m.issues[issue].error_type.includes('deadline')) duration = Math.max(duration, 5000 + r() * 400)
    } else r()
    traces.push({ idx, route: ri, env, offset, duration: Math.round(duration * 100) / 100, error: errorAt >= 0, errorAt, issue, chain })
  }
  traces.sort((a, b) => a.offset - b.offset)

  const bgLogs = m.services.map((s) => {
    const on = active(m.services.indexOf(s))
    const k = on ? lf : 0
    return {
      debug: poisson(r, 1.4 * k),
      info: poisson(r, 2.2 * k),
      warn: poisson(r, 0.3 * k),
      error: poisson(r, 0.05 * k),
      fatal: 0,
    }
  })

  const bgErrors: Array<[number, string, number]> = []
  m.issues.forEach((it, i) => {
    if (it.firstSeen > t0) return
    const c = poisson(r, it.rate * lf * spikeFactor(it.spike, t0))
    const envs = m.services[it.svc].envs
    for (let k = 0; k < c; k++) {
      bgErrors.push([i, envs.includes('staging') && r() < 0.15 ? 'staging' : envs[0], Math.floor(r() * SLOT_MS)])
    }
  })
  bgErrors.sort((a, b) => a[2] - b[2])

  const seeds = { slot, traces, bgLogs, bgErrors }
  if (seedCache.size > 40_000) seedCache.clear()
  seedCache.set(key, seeds)
  return seeds
}

/** Telemetry older than this is treated as expired, which also bounds every scan. */
export const RETENTION_MS = 31 * DAY

export function slotsIn(from: number, to: number): [number, number] {
  const end = Math.min(to, Date.now())
  const start = Math.max(from, Date.now() - RETENTION_MS)
  return [Math.floor(start / SLOT_MS), Math.floor((end - 1) / SLOT_MS)]
}

// ---------------------------------------------------------------- traces

export function traceId(m: ProjectModel, slot: number, idx: number): string {
  return hex(slot, 8) + hex(idx, 4) + m.tag
}

export function parseTraceId(id: string): { slot: number; idx: number; tag: string } | null {
  if (!/^[0-9a-f]{32}$/.test(id)) return null
  return { slot: parseInt(id.slice(0, 8), 16), idx: parseInt(id.slice(8, 12), 16), tag: id.slice(12) }
}

function spanId(trace: string, n: number): string {
  return hex(hash32(trace + ':' + n), 8) + hex(hash32(n + ':' + trace), 8)
}

/** Durations each chain position contributes, as a fraction of the root. */
const CHAIN_SHARE = [1, 0.86, 0.42, 0.25]

export function serviceShare(chainPos: number, frontendRoot: boolean): number {
  return frontendRoot ? CHAIN_SHARE[chainPos] ?? 0.2 : CHAIN_SHARE[chainPos + 1] ?? 0.2
}

export function buildSpans(m: ProjectModel, slot: number, seed: TraceSeed): Span[] {
  const tid = traceId(m, slot, seed.idx)
  const rt = m.routes[seed.route]
  const r = mulberry32(hash32(tid))
  const start0 = slot * SLOT_MS + seed.offset
  const spans: Span[] = []
  let n = 0
  const add = (
    parent: Span | null,
    svcIdx: number,
    name: string,
    kind: Span['kind'],
    start: number,
    duration: number,
    attributes: Span['attributes'],
  ): Span => {
    const s: Span = {
      trace_id: tid,
      span_id: spanId(tid, n++),
      parent_span_id: parent?.span_id ?? null,
      service_id: m.services[svcIdx].id,
      service: m.services[svcIdx].name,
      environment: seed.env,
      name,
      kind,
      start: Math.round(start * 1000) / 1000,
      duration_ms: Math.max(0.05, Math.round(duration * 1000) / 1000),
      status: 'ok',
      status_message: '',
      attributes,
    }
    spans.push(s)
    return s
  }
  const route = `${rt.method} ${rt.path}`
  const status = seed.error ? (m.issues[seed.issue]?.error_type.includes('deadline') ? 504 : 500) : rt.method === 'POST' ? 201 : 200
  const D = seed.duration
  const chain = seed.chain
  const frontendRoot = m.services[chain[0]].frontend
  let parent: Span
  let cursor = start0
  let budget = D
  if (frontendRoot) {
    parent = add(null, chain[0], route, 'client', start0, D, {
      'http.method': rt.method,
      'http.url': `https://app.example.com${rt.path.replace(':id', String(1000 + Math.floor(r() * 9000))).replace(':slug', 'release-notes')}`,
      'http.status_code': status,
      'browser.name': pick(r, ['Chrome', 'Safari', 'Firefox', 'Edge']),
    })
    cursor = start0 + D * (0.03 + r() * 0.03)
    budget = D * 0.9
  } else {
    parent = null as unknown as Span
  }
  const backPos = frontendRoot ? 1 : 0
  if (chain[backPos] !== undefined) {
    const be = chain[backPos]
    const server = add(frontendRoot ? parent : null, be, route, 'server', cursor, budget, {
      'http.method': rt.method,
      'http.route': rt.path,
      'http.status_code': status,
      'net.host.name': m.services[be].name,
      'user.id': `usr_${(hash32(tid) % 90000) + 10000}`,
    })
    if (!frontendRoot) parent = server
    let c = cursor + budget * 0.02
    const auth = add(server, be, 'auth.verify_session', 'internal', c, budget * (0.03 + r() * 0.03), { 'auth.method': 'session' })
    c = auth.start + auth.duration_ms + 0.2
    const dbDur = budget * (0.12 + r() * 0.2)
    const [dbSystem, ...stmt] = rt.db.split(' ')
    add(server, be, rt.db, 'client', c, dbDur, {
      'db.system': dbSystem.split('.')[0],
      'db.operation': dbSystem.split('.')[1] ?? 'query',
      'db.statement': `${dbSystem.split('.')[1] ?? 'query'} ${stmt.join(' ')} { tenant_id: ?, status: ? }`,
    })
    c += dbDur + 0.3
    for (let k = backPos + 1; k < chain.length; k++) {
      const down = chain[k]
      const queued = rt.queueAt === k
      const share = budget * (queued ? 0.08 : 0.42 + r() * 0.1)
      const call = add(server, be, queued ? `publish ${m.services[down].name}.jobs` : `POST http://${m.services[down].name}/internal${rt.path}`, queued ? 'producer' : 'client', c, share, queued ? { 'messaging.system': 'redis', 'messaging.destination': `${m.services[down].name}.jobs` } : { 'http.method': 'POST', 'net.peer.name': m.services[down].name })
      const inner = add(call, down, queued ? `process ${m.services[down].name}.jobs` : `POST /internal${rt.path}`, queued ? 'consumer' : 'server', c + (queued ? share * 0.9 : share * 0.04), queued ? budget * (0.3 + r() * 0.4) : share * 0.9, queued ? { 'messaging.system': 'redis', 'job.attempt': 1 } : { 'http.route': `/internal${rt.path}` })
      const work = add(inner, down, pick(r, ['compute.features', 'render.template', 'model.predict', 'serialize.response']), 'internal', inner.start + inner.duration_ms * 0.1, inner.duration_ms * (0.4 + r() * 0.3), {})
      void work
      c += share + 0.4
    }
    if (rt.external) {
      add(server, be, `POST https://${rt.external}`, 'client', c, budget * 0.25, { 'http.method': 'POST', 'net.peer.name': rt.external, 'http.status_code': 200 })
    }
  }
  if (seed.error) {
    const it = m.issues[seed.issue]
    const svcId = m.services[it.svc].id
    // Mark the deepest span of the failing service, then its ancestors' status.
    const own = spans.filter((s) => s.service_id === svcId)
    const target = own[own.length - 1] ?? spans[0]
    target.status = 'error'
    target.status_message = `${it.error_type}: ${it.message}`
    target.attributes = { ...target.attributes, 'exception.type': it.error_type, 'exception.message': it.message }
    let p = target.parent_span_id
    while (p) {
      const s = spans.find((x) => x.span_id === p)
      if (!s) break
      if (s.kind === 'server' || s.kind === 'client') s.status = 'error'
      p = s.parent_span_id
    }
  }
  return spans
}

export function errorSpanFor(spans: Span[], m: ProjectModel, seed: TraceSeed): Span | null {
  if (!seed.error) return null
  const svcId = m.services[m.issues[seed.issue].svc].id
  return spans.find((s) => s.service_id === svcId && s.status_message) ?? null
}

// ---------------------------------------------------------------- logs

/** Severity counts the trace-linked logs of one trace produce. */
export function traceLogCounts(m: ProjectModel, seed: TraceSeed): Array<[number, LogSeverity, number]> {
  const out: Array<[number, LogSeverity, number]> = []
  const frontendRoot = m.services[seed.chain[0]].frontend
  seed.chain.forEach((svc, pos) => {
    if (frontendRoot && pos === 0) return
    out.push([svc, 'info', 1])
    if (pos === (frontendRoot ? 1 : 0)) out.push([svc, 'debug', 1])
  })
  if (seed.error) {
    const it = m.issues[seed.issue]
    out.push([it.svc, it.unhandled ? 'fatal' : 'error', 1])
  }
  return out
}

const BG: Record<'backend' | 'frontend', Record<Exclude<LogSeverity, 'fatal'>, string[]>> = {
  backend: {
    debug: ['config watcher: no changes', 'gc pause {n}ms', 'connection pool stats: {n} idle, 3 in use', 'feature flags refreshed'],
    info: ['health check ok', 'cache refreshed: {n} keys', 'scheduler tick: {n} jobs due', 'connected to primary database', 'processed batch of {n} records'],
    warn: ['slow query took {n}ms', 'retrying delivery (attempt 2/5)', 'rate limit at 87% of quota', 'request body larger than 512KiB'],
    error: ['failed to publish metrics: connection refused', 'cache unavailable, falling back to database'],
  },
  frontend: {
    debug: ['route prefetch: {n} assets', 'service worker: cache hit'],
    info: ['page view', 'session started', 'web vitals: LCP {n}ms'],
    warn: ['long task blocked main thread for {n}ms', 'image failed to load, using placeholder'],
    error: ['websocket closed unexpectedly (code 1006)'],
  },
}

export function buildSlotLogs(m: ProjectModel, slot: number, seeds: SlotSeeds): LogEntry[] {
  const r = mulberry32(hash32(m.tag + ':logs:' + slot))
  const out: LogEntry[] = []
  const t0 = slot * SLOT_MS
  let n = 0
  const mk = (svc: number, severity: LogSeverity, ts: number, message: string, env: string, trace: string | null, span: string | null, attributes: LogEntry['attributes']): LogEntry => ({
    id: hex(slot, 8) + hex(n++, 4) + m.tag.slice(0, 8),
    timestamp: new Date(ts).toISOString(),
    severity,
    message,
    service_id: m.services[svc].id,
    service: m.services[svc].name,
    environment: env,
    trace_id: trace,
    span_id: span,
    attributes: { host: `${m.services[svc].name}-${(hash32(m.services[svc].id) % 7) + 1}`, ...attributes },
  })
  for (const seed of seeds.traces) {
    const spans = buildSpans(m, slot, seed)
    const rt = m.routes[seed.route]
    const tid = spans[0].trace_id
    for (const [svc, sev] of traceLogCounts(m, seed)) {
      const svcSpans = spans.filter((s) => s.service_id === m.services[svc].id)
      const span = svcSpans[0] ?? spans[0]
      let msg: string
      const attrs: LogEntry['attributes'] = {}
      if (sev === 'error' || sev === 'fatal') {
        const it = m.issues[seed.issue]
        const es = errorSpanFor(spans, m, seed) ?? span
        msg = `${it.error_type}: ${it.message}`
        attrs['error.type'] = it.error_type
        attrs['http.route'] = rt.path
        out.push(mk(svc, sev, es.start + es.duration_ms, msg, seed.env, tid, es.span_id, attrs))
        continue
      }
      if (sev === 'debug') {
        const dbs = svcSpans.find((s) => s.kind === 'client' && s.attributes['db.system']) ?? span
        msg = `${dbs.name} completed in ${dbs.duration_ms.toFixed(1)}ms`
        attrs['db.system'] = String(dbs.attributes['db.system'] ?? 'db')
        out.push(mk(svc, sev, dbs.start + dbs.duration_ms, msg, seed.env, tid, dbs.span_id, attrs))
        continue
      }
      const status = Number(span.attributes['http.status_code'] ?? 200)
      msg = span.kind === 'consumer' ? `job ${span.name.replace('process ', '')} completed in ${span.duration_ms.toFixed(0)}ms` : `${span.name} ${status} in ${span.duration_ms.toFixed(0)}ms`
      attrs['http.method'] = rt.method
      attrs['http.route'] = String(span.attributes['http.route'] ?? rt.path)
      attrs['http.status_code'] = status
      attrs['duration_ms'] = Math.round(span.duration_ms)
      attrs['request_id'] = `req_${tid.slice(0, 12)}`
      out.push(mk(svc, sev, span.start + span.duration_ms, msg, seed.env, tid, span.span_id, attrs))
    }
  }
  seeds.bgLogs.forEach((counts, svc) => {
    const kind = m.services[svc].frontend ? 'frontend' : 'backend'
    for (const sev of SEVERITIES) {
      if (sev === 'fatal') continue
      for (let k = 0; k < counts[sev]; k++) {
        const tpl = pick(r, BG[kind][sev])
        const num = Math.round(sev === 'warn' ? 400 + r() * 2500 : 2 + r() * 1400)
        out.push(
          mk(svc, sev, t0 + Math.floor(r() * SLOT_MS), tpl.replace('{n}', String(num)), m.services[svc].envs[0] ?? 'production', null, null, {
            component: pick(r, ['scheduler', 'cache', 'db', 'http', 'runtime']),
          }),
        )
      }
    }
  })
  out.sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : a.id < b.id ? 1 : -1))
  return out
}

// ---------------------------------------------------------------- errors

export interface Occurrence {
  id: string
  issue: number
  ts: number
  env: string
  slot: number
  /** Trace seed index when the error happened inside a trace. */
  traceIdx: number | null
}

export function occurrenceId(m: ProjectModel, slot: number, k: number): string {
  // slot (8) - kind+index (4) - rest from project tag; parseable, UUID-shaped.
  return `${hex(slot, 8)}-${hex(k, 4)}-4${m.tag.slice(0, 3)}-a${m.tag.slice(3, 6)}-${m.tag.slice(6, 18)}`
}

export function parseOccurrenceId(id: string): { slot: number; k: number; tagPrefix: string } | null {
  const mt = /^([0-9a-f]{8})-([0-9a-f]{4})-4([0-9a-f]{3})-a([0-9a-f]{3})-([0-9a-f]{12})$/.exec(id)
  if (!mt) return null
  return { slot: parseInt(mt[1], 16), k: parseInt(mt[2], 16), tagPrefix: mt[3] + mt[4] + mt[5] }
}

export function slotOccurrences(m: ProjectModel, slot: number, seeds: SlotSeeds): Occurrence[] {
  const out: Occurrence[] = []
  let k = 0
  for (const t of seeds.traces) {
    if (t.error) out.push({ id: occurrenceId(m, slot, k), issue: t.issue, ts: slot * SLOT_MS + t.offset + t.duration * 0.6, env: t.env, slot, traceIdx: t.idx })
    k++
  }
  k = 0x800
  for (const [issue, env, off] of seeds.bgErrors) {
    out.push({ id: occurrenceId(m, slot, k++), issue, ts: slot * SLOT_MS + off, env, slot, traceIdx: null })
  }
  return out
}

export function eventAttributes(m: ProjectModel, occ: Occurrence): Record<string, string | number | boolean> {
  const r = mulberry32(hash32(occ.id))
  const svc = m.services[m.issues[occ.issue].svc]
  const base: Record<string, string | number | boolean> = {
    'user.id': `usr_${10000 + Math.floor(r() * 90000)}`,
    'request.id': `req_${hex(hash32(occ.id), 8)}`,
  }
  if (svc.frontend) {
    base['browser.name'] = pick(r, ['Chrome 131', 'Safari 18.1', 'Firefox 133', 'Edge 131'])
    base['url'] = pick(r, ['/bookings', '/checkout', '/account', '/'])
    base['viewport'] = pick(r, ['1440x900', '390x844', '1920x1080'])
  } else {
    base['http.method'] = pick(r, ['GET', 'POST', 'PUT'])
    base['tenant.id'] = `tnt_${100 + Math.floor(r() * 40)}`
    base['retry'] = r() < 0.2
  }
  return base
}

export function appVersion(svc: SvcInfo, ts: number): string {
  const days = Math.floor((ts - svc.since) / (3 * DAY))
  return `1.${4 + Math.floor(days / 6)}.${days % 6}`
}

export function hostFor(svc: SvcInfo, key: string): string {
  return svc.frontend ? 'browser' : `${svc.name}-${(hash32(key) % 4) + 1}`
}

// ---------------------------------------------------------------- metrics helpers

export function cpuAt(svcId: string, t: number): number {
  const ph = (hash32(svcId) % 100) / 100
  const base = 18 + (hash32(svcId) % 25)
  return Math.max(2, Math.min(98, base * load(t) + 6 * Math.sin(t / 3.6e6 + ph * 6) + 3 * gaussian(mulberry32(hash32(svcId + t)))))
}

export function memoryAt(svcId: string, t: number): number {
  const base = 180 + (hash32(svcId) % 400)
  const saw = ((t / 3.6e6 + (hash32(svcId) % 24)) % 24) / 24 // restarts daily
  return base + 140 * saw + 10 * Math.sin(t / 9e5)
}

// ---------------------------------------------------------------- issue templates

type TemplateDef = Omit<IssueTemplate, 'id' | 'svc' | 'firstSeen' | 'spike' | 'culprit'> & {
  firstSeenAgo: number
  spike?: { agoMin: number; widthMin: number; mult: number }
}

const f = (fn: string, file: string, line: number, inProject = true): StackFrame => ({ function: fn, file, line, in_project: inProject })

function issueTemplates(svc: SvcInfo): TemplateDef[] {
  const pkg = `github.com/acme/${svc.name}`
  const mod = svc.name.replace(/-/g, '_')
  switch (svc.language) {
    case 'go':
      return [
        {
          key: 'deadline',
          error_type: 'context.deadlineExceededError',
          message: 'context deadline exceeded',
          stack: [
            f(`${pkg}/internal/pricing.(*Client).Quote`, 'internal/pricing/client.go', 88),
            f(`${pkg}/internal/booking.(*Service).Create`, 'internal/booking/service.go', 142),
            f(`${pkg}/internal/httpapi.(*Handler).CreateBooking`, 'internal/httpapi/bookings.go', 57),
            f('github.com/gin-gonic/gin.(*Context).Next', 'gin@v1.10.0/context.go', 185, false),
            f('net/http.serverHandler.ServeHTTP', 'net/http/server.go', 3301, false),
          ],
          causes: [{ error_type: '*url.Error', message: 'Post "http://pricing-service/quote": context deadline exceeded', stack: [] }],
          unhandled: false,
          rate: 0.01,
          traceWeight: 2,
          firstSeenAgo: 40 * DAY,
          spike: { agoMin: 20, widthMin: 30, mult: 9 },
        },
        {
          key: 'dupkey',
          error_type: 'mongo.WriteException',
          message: 'write exception: E11000 duplicate key error collection: bookings index: slot_id_1',
          stack: [
            f('go.mongodb.org/mongo-driver/v2/mongo.(*Collection).InsertOne', 'mongo/collection.go', 361, false),
            f(`${pkg}/internal/store.(*Bookings).Insert`, 'internal/store/bookings.go', 73),
            f(`${pkg}/internal/booking.(*Service).Create`, 'internal/booking/service.go', 158),
            f(`${pkg}/internal/httpapi.(*Handler).CreateBooking`, 'internal/httpapi/bookings.go', 57),
          ],
          causes: [],
          unhandled: false,
          rate: 0.03,
          traceWeight: 3,
          firstSeenAgo: 25 * DAY,
        },
        {
          key: 'nilptr',
          error_type: 'runtime.Error',
          message: 'runtime error: invalid memory address or nil pointer dereference',
          stack: [
            f(`${pkg}/internal/booking.(*Service).ApplyCoupon`, 'internal/booking/coupon.go', 31),
            f(`${pkg}/internal/booking.(*Service).Update`, 'internal/booking/service.go', 201),
            f(`${pkg}/internal/httpapi.(*Handler).UpdateBooking`, 'internal/httpapi/bookings.go', 98),
            f('runtime.panicmem', 'runtime/panic.go', 262, false),
          ],
          causes: [],
          unhandled: true,
          rate: 0.003,
          traceWeight: 0.6,
          firstSeenAgo: 9 * DAY,
        },
        {
          key: 'validation',
          error_type: 'validator.ValidationErrors',
          message: "Key: 'CreateBookingRequest.StartsAt' Error:Field validation for 'StartsAt' failed on the 'required' tag",
          stack: [
            f(`${pkg}/internal/httpapi.bind`, 'internal/httpapi/bind.go', 22),
            f(`${pkg}/internal/httpapi.(*Handler).CreateBooking`, 'internal/httpapi/bookings.go', 41),
          ],
          causes: [],
          unhandled: false,
          rate: 0.05,
          traceWeight: 0,
          firstSeenAgo: 60 * DAY,
        },
      ]
    case 'react':
    case 'javascript':
      return [
        {
          key: 'undefined-map',
          error_type: 'TypeError',
          message: "Cannot read properties of undefined (reading 'map')",
          stack: [
            f('BookingList', 'src/features/bookings/BookingList.tsx', 42),
            f('renderWithHooks', 'node_modules/react-dom/cjs/react-dom.production.js', 5481, false),
            f('updateFunctionComponent', 'node_modules/react-dom/cjs/react-dom.production.js', 6224, false),
            f('performUnitOfWork', 'node_modules/react-dom/cjs/react-dom.production.js', 11132, false),
          ],
          causes: [],
          unhandled: true,
          rate: 0.035,
          traceWeight: 0,
          firstSeenAgo: 14 * DAY,
        },
        {
          key: 'chunk',
          error_type: 'ChunkLoadError',
          message: 'Loading chunk 412 failed. (timeout: https://cdn.example.com/assets/412.3f9c1.js)',
          stack: [f('__webpack_require__.f.j', 'webpack/runtime/jsonp chunk loading', 27, false), f('lazyRoute', 'src/app/router.tsx', 18)],
          causes: [],
          unhandled: true,
          rate: 0.015,
          traceWeight: 0,
          firstSeenAgo: 30 * DAY,
        },
        {
          key: 'http-502',
          error_type: 'HTTPError',
          message: 'Request failed with status code 502',
          stack: [
            f('request', 'src/services/api/client.ts', 64),
            f('fetchBookings', 'src/features/bookings/api.ts', 12),
            f('queryFn', 'src/features/bookings/useBookings.ts', 9),
          ],
          causes: [],
          unhandled: false,
          rate: 0.01,
          traceWeight: 2,
          firstSeenAgo: 50 * DAY,
        },
        ...(svc.language === 'javascript'
          ? [
              {
                key: 'gtag',
                error_type: 'ReferenceError',
                message: 'gtag is not defined',
                stack: [f('trackSignup', 'src/lib/analytics.js', 8), f('onSubmit', 'src/components/SignupForm.jsx', 33)],
                causes: [],
                unhandled: true,
                rate: 0.04,
                traceWeight: 0,
                firstSeenAgo: 20 * DAY,
              } satisfies TemplateDef,
            ]
          : []),
      ]
    case 'node':
      return [
        {
          key: 'econnreset',
          error_type: 'Error',
          message: 'connect ECONNRESET 10.0.3.21:587',
          stack: [
            f('TLSSocket.onConnectEnd', 'node:_tls_wrap', 1727, false),
            f('SMTPConnection._onError', 'node_modules/nodemailer/lib/smtp-connection/index.js', 812, false),
            f('sendEmail', 'src/channels/email.ts', 61),
            f('processJob', 'src/worker.ts', 44),
          ],
          causes: [],
          unhandled: false,
          rate: 0.03,
          traceWeight: 2,
          firstSeenAgo: 33 * DAY,
        },
        {
          key: 'twilio',
          error_type: 'RestException',
          message: "The 'To' number +1555010xxxx is not a valid phone number.",
          stack: [f('RestException', 'node_modules/twilio/lib/base/RestException.js', 19, false), f('sendSms', 'src/channels/sms.ts', 28), f('processJob', 'src/worker.ts', 51)],
          causes: [],
          unhandled: false,
          rate: 0.012,
          traceWeight: 1,
          firstSeenAgo: 45 * DAY,
        },
        {
          key: 'stalled',
          error_type: 'UnhandledPromiseRejection',
          message: 'job 8812 stalled more than allowable limit',
          stack: [f('Worker.moveStalledJobsToWait', 'node_modules/bullmq/dist/cjs/classes/worker.js', 702, false), f('startWorker', 'src/worker.ts', 12)],
          causes: [],
          unhandled: true,
          rate: 0.004,
          traceWeight: 0,
          firstSeenAgo: 6 * DAY,
        },
      ]
    case 'python':
      return [
        {
          key: 'keyerror',
          error_type: 'KeyError',
          message: "'customer_segment'",
          stack: [
            f('build_features', `${mod}/features.py`, 118),
            f('quote', `${mod}/api/quote.py`, 44),
            f('run_endpoint_function', 'fastapi/routing.py', 212, false),
            f('app', 'starlette/routing.py', 74, false),
          ],
          causes: [],
          unhandled: true,
          rate: 0.04,
          traceWeight: 3,
          firstSeenAgo: 3 * 3_600_000,
        },
        {
          key: 'nan',
          error_type: 'ValueError',
          message: 'Input contains NaN, infinity or a value too large for dtype(float64).',
          stack: [f('_assert_all_finite', 'sklearn/utils/validation.py', 161, false), f('predict', 'sklearn/ensemble/_forest.py', 981, false), f('predict_price', `${mod}/model.py`, 57)],
          causes: [],
          unhandled: false,
          rate: 0.015,
          traceWeight: 1,
          firstSeenAgo: 18 * DAY,
        },
      ]
    case 'php':
      return [
        {
          key: 'dup-entry',
          error_type: 'Illuminate\\Database\\QueryException',
          message: "SQLSTATE[23000]: Integrity constraint violation: 1062 Duplicate entry 'jane@example.com' for key 'leads_email_unique'",
          stack: [f('Illuminate\\Database\\Connection::runQueryCallback', 'vendor/laravel/framework/src/Illuminate/Database/Connection.php', 829, false), f('App\\Http\\Controllers\\LeadController::store', 'app/Http/Controllers/LeadController.php', 41)],
          causes: [{ error_type: 'PDOException', message: "SQLSTATE[23000]: Integrity constraint violation: 1062 Duplicate entry", stack: [] }],
          unhandled: false,
          rate: 0.02,
          traceWeight: 3,
          firstSeenAgo: 28 * DAY,
        },
        {
          key: 'undefined-key',
          error_type: 'ErrorException',
          message: 'Undefined array key "utm_source"',
          stack: [f('App\\Support\\Attribution::fromRequest', 'app/Support/Attribution.php', 17), f('App\\Http\\Controllers\\LeadController::store', 'app/Http/Controllers/LeadController.php', 29)],
          causes: [],
          unhandled: false,
          rate: 0.035,
          traceWeight: 1,
          firstSeenAgo: 12 * DAY,
        },
      ]
    default:
      return [
        {
          key: 'npe',
          error_type: svc.language === 'java' ? 'java.lang.NullPointerException' : 'Error',
          message: svc.language === 'java' ? 'Cannot invoke "Order.getItems()" because "order" is null' : 'unexpected nil value',
          stack: [f(`com.acme.${mod}.OrderService.total`, 'OrderService.java', 52), f(`com.acme.${mod}.OrderController.get`, 'OrderController.java', 31)],
          causes: [],
          unhandled: false,
          rate: 0.02,
          traceWeight: 2,
          firstSeenAgo: 10 * DAY,
        },
        {
          key: 'timeout',
          error_type: svc.language === 'java' ? 'java.net.SocketTimeoutException' : 'TimeoutError',
          message: 'Read timed out',
          stack: [f(`com.acme.${mod}.InventoryClient.reserve`, 'InventoryClient.java', 77)],
          causes: [],
          unhandled: false,
          rate: 0.01,
          traceWeight: 1,
          firstSeenAgo: 20 * DAY,
        },
      ]
  }
}
