import { bucketFor } from '@/lib/time-range'
import type {
  AlertEvent,
  AlertRule,
  ErrorEvent,
  Issue,
  LogEntry,
  LogSeverity,
  MetricsResponse,
  OverviewResponse,
  Page,
  Series,
  ServiceHealth,
  Trace,
  TraceSummary,
} from '@/types/api'
import type { TestEvent } from './db'
import { hash32, mulberry32, stableId } from './rng'
import {
  appVersion,
  buildSlotLogs,
  buildSpans,
  cpuAt,
  errorSpanFor,
  eventAttributes,
  hostFor,
  memoryAt,
  parseOccurrenceId,
  parseTraceId,
  serviceShare,
  SESSION_START,
  SLOT_MS,
  slotOccurrences,
  slotSeeds,
  slotsIn,
  traceId,
  traceLogCounts,
  type Occurrence,
  type ProjectModel,
  type TraceSeed,
} from './telemetry'

/** Upper bound on slots scanned by one paged request, so selective filters stay fast. */
const MAX_SCAN = 4000

export interface Ctx {
  model: ProjectModel
  tests: TestEvent[]
  issueState: Record<string, { status: Issue['status']; assignee_id: string | null }>
  users: Map<string, { id: string; name: string; email: string }>
}

export interface Filters {
  from: number
  to: number
  service_ids: string[]
  environments: string[]
}

const svcOk = (f: Filters, id: string) => !f.service_ids.length || f.service_ids.includes(id)
const envOk = (f: Filters, env: string) => !f.environments.length || f.environments.includes(env)

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[i]
}

function round(n: number, d = 2) {
  const k = 10 ** d
  return Math.round(n * k) / k
}

// ------------------------------------------------------------------ logs

export interface LogFilters extends Filters {
  severities: LogSeverity[]
  q: string
  trace_id: string
  span_id: string
}

function testLogs(ctx: Ctx): LogEntry[] {
  return ctx.tests.map((t) => ({
    id: t.id,
    timestamp: t.timestamp,
    severity: t.kind === 'error' ? 'error' : 'info',
    message: t.kind === 'error' ? `TestError: ${t.message}` : t.message,
    service_id: t.service_id,
    service: ctx.model.services.find((s) => s.id === t.service_id)?.name ?? 'unknown',
    environment: t.environment,
    trace_id: null,
    span_id: null,
    attributes: { source: 'observeflow-ui test event' },
  }))
}

function matchLog(f: LogFilters, l: LogEntry): boolean {
  if (!svcOk(f, l.service_id) || !envOk(f, l.environment)) return false
  if (f.severities.length && !f.severities.includes(l.severity)) return false
  if (f.trace_id && l.trace_id !== f.trace_id) return false
  if (f.span_id && l.span_id !== f.span_id) return false
  if (f.q) {
    const q = f.q.toLowerCase()
    if (!l.message.toLowerCase().includes(q) && !JSON.stringify(l.attributes).toLowerCase().includes(q) && l.trace_id !== f.q) return false
  }
  const t = Date.parse(l.timestamp)
  return t >= f.from && t < f.to && t <= Date.now()
}

/** Cursor: "<timestamp ms>:<id>" of the last item returned. */
export function queryLogs(ctx: Ctx, f: LogFilters, cursor: string | null, limit: number): Page<LogEntry> {
  const m = ctx.model
  let cTs = Infinity
  let cId = ''
  if (cursor) {
    const [a, b] = cursor.split(':')
    cTs = Number(a)
    cId = b ?? ''
  }
  const before = (l: LogEntry) => {
    const t = Date.parse(l.timestamp)
    return t < cTs || (t === cTs && l.id < cId)
  }
  const items: LogEntry[] = []
  // A trace id pins the search to a single slot.
  const traced = f.trace_id ? parseTraceId(f.trace_id) : null
  const [lo, hi0] = slotsIn(f.from, f.to)
  const hi = Math.min(hi0, Number.isFinite(cTs) ? Math.floor(cTs / SLOT_MS) : hi0)
  const tests = testLogs(ctx).filter((l) => matchLog(f, l) && before(l))
  let scanned = 0
  let s = traced ? Math.min(hi, traced.slot) : hi
  const stop = traced ? Math.max(lo, traced.slot) : lo
  for (; s >= stop && items.length < limit && scanned < MAX_SCAN; s--, scanned++) {
    const logs = buildSlotLogs(m, s, slotSeeds(m, s))
    for (const l of logs) if (matchLog(f, l) && before(l)) items.push(l)
  }
  // A trace near the end of a minute writes logs stamped in the next minute,
  // so the slot below the last one scanned can still hold newer lines.
  if (s >= stop - 1 && s >= 0) {
    for (const l of buildSlotLogs(m, s, slotSeeds(m, s))) if (matchLog(f, l) && before(l)) items.push(l)
  }
  const merged = [...items, ...tests.filter((l) => Date.parse(l.timestamp) >= s * SLOT_MS)]
  merged.sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : a.id < b.id ? 1 : -1))
  const page = merged.slice(0, limit)
  const exhausted = s < stop && page.length === merged.length
  const last = page[page.length - 1]
  let next: string | null = null
  if (!exhausted) next = last ? `${Date.parse(last.timestamp)}:${last.id}` : `${s * SLOT_MS + SLOT_MS}:`
  return { items: page, total: f.q || f.span_id || f.trace_id ? -1 : countLogs(ctx, f), next_cursor: next }
}

function slotLogCounts(m: ProjectModel, slot: number, f: Filters, sevs: LogSeverity[], add: (sev: LogSeverity, n: number) => void) {
  const seeds = slotSeeds(m, slot)
  for (const t of seeds.traces) {
    if (!envOk(f, t.env)) continue
    for (const [svc, sev, n] of traceLogCounts(m, t)) {
      if (svcOk(f, m.services[svc].id) && (!sevs.length || sevs.includes(sev))) add(sev, n)
    }
  }
  seeds.bgLogs.forEach((c, svc) => {
    const s = m.services[svc]
    if (!svcOk(f, s.id) || !envOk(f, s.envs[0] ?? 'production')) return
    for (const sev of Object.keys(c) as LogSeverity[]) if (c[sev] && (!sevs.length || sevs.includes(sev))) add(sev, c[sev])
  })
}

/**
 * Exact count of matching logs. Inner minutes are counted from seeds; the
 * minutes at either edge are built in full, because their lines can fall on
 * either side of the range boundary.
 */
export function countLogs(ctx: Ctx, f: LogFilters): number {
  const m = ctx.model
  let total = 0
  const [lo, hi] = slotsIn(f.from, f.to)
  const edge = new Set([lo - 1, lo, hi - 1, hi])
  for (let s = lo; s <= hi; s++) if (!edge.has(s)) slotLogCounts(m, s, f, f.severities, (_, n) => (total += n))
  for (const s of edge) if (s >= lo - 1 && s <= hi) total += buildSlotLogs(m, s, slotSeeds(m, s)).filter((l) => matchLog(f, l)).length
  return total + testLogs(ctx).filter((l) => matchLog(f, l)).length
}

export function logHistogram(ctx: Ctx, f: LogFilters): { bucket_ms: number; series: Series[] } {
  const bucket = bucketFor(f.from, f.to, 60)
  const start = Math.floor(f.from / bucket) * bucket
  const nb = Math.ceil((f.to - start) / bucket)
  const sevs: LogSeverity[] = ['debug', 'info', 'warn', 'error', 'fatal']
  const data: Record<LogSeverity, number[]> = Object.fromEntries(sevs.map((s) => [s, new Array(nb).fill(0)])) as Record<LogSeverity, number[]>
  const [lo, hi] = slotsIn(f.from, f.to)
  for (let s = lo; s <= hi; s++) {
    const b = Math.floor((s * SLOT_MS - start) / bucket)
    slotLogCounts(ctx.model, s, f, f.severities, (sev, n) => (data[sev][b] += n))
  }
  for (const l of testLogs(ctx)) {
    if (!matchLog({ ...f, q: '' }, l)) continue
    data[l.severity][Math.floor((Date.parse(l.timestamp) - start) / bucket)] += 1
  }
  return {
    bucket_ms: bucket,
    series: sevs
      .filter((s) => !f.severities.length || f.severities.includes(s))
      .map((s) => ({ name: s, points: data[s].map((v, i) => [start + i * bucket, v] as [number, number]) })),
  }
}

// ------------------------------------------------------------------ errors

export const TEST_ISSUE_KEY = 'test-event'

interface IssueStats {
  count: number
  trend: number[]
  envs: Set<string>
  last: number
}

function eachOccurrence(m: ProjectModel, from: number, to: number, fn: (o: Occurrence) => void) {
  const [lo, hi] = slotsIn(from, to)
  for (let s = lo - 1; s <= hi; s++) {
    for (const o of slotOccurrences(m, s, slotSeeds(m, s))) if (o.ts >= from && o.ts < to && o.ts <= Date.now()) fn(o)
  }
}

let lastSeenCache: { key: string; value: Map<number, number> } | null = null

/** Most recent occurrence of each issue within the last seven days. */
function lastSeen(m: ProjectModel): Map<number, number> {
  const key = m.tag + ':' + m.services.length + ':' + Math.floor(Date.now() / SLOT_MS)
  if (lastSeenCache?.key === key) return lastSeenCache.value
  const out = new Map<number, number>()
  const now = Date.now()
  const [lo, hi] = slotsIn(now - 7 * 86_400_000, now)
  for (let s = hi; s >= lo && out.size < m.issues.length; s--) {
    for (const o of slotOccurrences(m, s, slotSeeds(m, s))) {
      if (o.ts <= now && (out.get(o.issue) ?? 0) < o.ts) out.set(o.issue, o.ts)
    }
  }
  lastSeenCache = { key, value: out }
  return out
}

export interface IssueFilters extends Filters {
  status: string[]
  q: string
  sort: 'last_seen' | 'first_seen' | 'count'
}

function testIssue(ctx: Ctx, f: Filters, buckets: number): Issue | null {
  const tests = ctx.tests.filter((t) => t.kind === 'error')
  if (!tests.length) return null
  const id = stableId(`issue:${ctx.model.id}:${TEST_ISSUE_KEY}`)
  const inRange = tests.filter((t) => {
    const ts = Date.parse(t.timestamp)
    return ts >= f.from && ts < f.to && svcOk(f, t.service_id) && envOk(f, t.environment)
  })
  const st = ctx.issueState[id]
  const trend = new Array(buckets).fill(0)
  for (const t of inRange) trend[Math.min(buckets - 1, Math.floor(((Date.parse(t.timestamp) - f.from) / (f.to - f.from)) * buckets))]++
  const svcIds = [...new Set(tests.map((t) => t.service_id))]
  return {
    id,
    project_id: ctx.model.id,
    error_type: 'TestError',
    message: 'This is a test event sent from ObserveFlow',
    culprit: 'observeflow-ui',
    status: st?.status ?? 'unresolved',
    assignee: st?.assignee_id ? ctx.users.get(st.assignee_id) ?? null : null,
    unhandled: false,
    first_seen: tests[0].timestamp,
    last_seen: tests[tests.length - 1].timestamp,
    count: inRange.length,
    total_count: tests.length,
    services: svcIds.map((sid) => ({ id: sid, name: ctx.model.services.find((s) => s.id === sid)?.name ?? 'unknown' })),
    environments: [...new Set(tests.map((t) => t.environment))],
    trend,
  }
}

export function issueList(ctx: Ctx, f: Filters, buckets = 24): Issue[] {
  const m = ctx.model
  const stats = new Map<number, IssueStats>()
  const width = (f.to - f.from) / buckets
  eachOccurrence(m, f.from, f.to, (o) => {
    const it = m.issues[o.issue]
    if (!svcOk(f, m.services[it.svc].id) || !envOk(f, o.env)) return
    let st = stats.get(o.issue)
    if (!st) stats.set(o.issue, (st = { count: 0, trend: new Array(buckets).fill(0), envs: new Set(), last: 0 }))
    st.count++
    st.trend[Math.min(buckets - 1, Math.floor((o.ts - f.from) / width))]++
    st.envs.add(o.env)
    st.last = Math.max(st.last, o.ts)
  })
  const seen = lastSeen(m)
  const out: Issue[] = []
  stats.forEach((st, i) => {
    const it = m.issues[i]
    const svc = m.services[it.svc]
    const state = ctx.issueState[it.id]
    const ageMin = (Date.now() - it.firstSeen) / SLOT_MS
    const beyond = Math.max(0, ageMin - 7 * 1440)
    out.push({
      id: it.id,
      project_id: m.id,
      error_type: it.error_type,
      message: it.message,
      culprit: it.culprit,
      status: state?.status ?? 'unresolved',
      assignee: state?.assignee_id ? ctx.users.get(state.assignee_id) ?? null : null,
      unhandled: it.unhandled,
      first_seen: new Date(it.firstSeen).toISOString(),
      last_seen: new Date(Math.max(seen.get(i) ?? 0, st.last)).toISOString(),
      count: st.count,
      total_count: Math.round(st.count * (ageMin < 7 * 1440 ? 1 : (7 * 1440) / Math.min(ageMin, (f.to - f.from) / SLOT_MS)) + beyond * it.rate * 0.85),
      services: [{ id: svc.id, name: svc.name }],
      environments: [...st.envs].sort(),
      trend: st.trend,
    })
  })
  const test = testIssue(ctx, f, buckets)
  if (test && test.count) out.push(test)
  return out
}

export function queryIssues(ctx: Ctx, f: IssueFilters, offset: number, limit: number): Page<Issue> {
  let items = issueList(ctx, f)
  if (f.status.length) items = items.filter((i) => f.status.includes(i.status))
  if (f.q) {
    const q = f.q.toLowerCase()
    items = items.filter((i) => `${i.error_type} ${i.message} ${i.culprit}`.toLowerCase().includes(q))
  }
  const key = f.sort
  items.sort((a, b) => (key === 'count' ? b.count - a.count : key === 'first_seen' ? (a.first_seen < b.first_seen ? 1 : -1) : a.last_seen < b.last_seen ? 1 : -1))
  const page = items.slice(offset, offset + limit)
  return { items: page, total: items.length, next_cursor: offset + limit < items.length ? String(offset + limit) : null }
}

export function issueExists(ctx: Ctx, id: string): boolean {
  return ctx.model.issues.some((i) => i.id === id) || (stableId(`issue:${ctx.model.id}:${TEST_ISSUE_KEY}`) === id && ctx.tests.some((t) => t.kind === 'error'))
}

export function getIssue(ctx: Ctx, id: string, f: Filters): Issue | null {
  const all = issueList(ctx, { ...f, service_ids: [], environments: [] })
  const found = all.find((i) => i.id === id)
  if (found) return found
  // The issue exists but had no occurrences in the range.
  const idx = ctx.model.issues.findIndex((i) => i.id === id)
  if (idx < 0) {
    const t = testIssue(ctx, { from: Date.now() - 31 * 86_400_000, to: Date.now() + 1, service_ids: [], environments: [] }, 24)
    return t && t.id === id ? { ...t, count: 0, trend: new Array(24).fill(0) } : null
  }
  const it = ctx.model.issues[idx]
  const svc = ctx.model.services[it.svc]
  const state = ctx.issueState[it.id]
  return {
    id: it.id,
    project_id: ctx.model.id,
    error_type: it.error_type,
    message: it.message,
    culprit: it.culprit,
    status: state?.status ?? 'unresolved',
    assignee: state?.assignee_id ? ctx.users.get(state.assignee_id) ?? null : null,
    unhandled: it.unhandled,
    first_seen: new Date(it.firstSeen).toISOString(),
    last_seen: new Date(lastSeen(ctx.model).get(idx) ?? it.firstSeen).toISOString(),
    count: 0,
    total_count: 0,
    services: [{ id: svc.id, name: svc.name }],
    environments: svc.envs,
    trend: new Array(24).fill(0),
  }
}

export function buildEvent(ctx: Ctx, o: Occurrence): ErrorEvent {
  const m = ctx.model
  const it = m.issues[o.issue]
  const svc = m.services[it.svc]
  let trace: string | null = null
  let span: string | null = null
  if (o.traceIdx !== null) {
    const seed = slotSeeds(m, o.slot).traces.find((t) => t.idx === o.traceIdx)
    if (seed) {
      const spans = buildSpans(m, o.slot, seed)
      trace = traceId(m, o.slot, seed.idx)
      span = errorSpanFor(spans, m, seed)?.span_id ?? null
    }
  }
  const r = mulberry32(hash32(o.id))
  // Vary line numbers of non-project frames a little so events differ.
  const stack = it.stack.map((fr) => (fr.in_project ? fr : { ...fr, line: fr.line + Math.floor(r() * 3) }))
  return {
    id: o.id,
    issue_id: it.id,
    timestamp: new Date(o.ts).toISOString(),
    service_id: svc.id,
    service: svc.name,
    environment: o.env,
    error_type: it.error_type,
    message: it.message,
    unhandled: it.unhandled,
    stack,
    causes: it.causes,
    attributes: eventAttributes(m, o),
    trace_id: trace,
    span_id: span,
    app_version: appVersion(svc, o.ts),
    hostname: hostFor(svc, o.id),
    sdk_name: sdkName(svc.language),
    sdk_version: '0.1.0',
  }
}

function sdkName(lang: string) {
  return lang === 'other' ? 'custom' : `observeflow-${lang === 'javascript' ? 'js' : lang}`
}

function testEvent(ctx: Ctx, t: TestEvent, issueId: string): ErrorEvent {
  const svc = ctx.model.services.find((s) => s.id === t.service_id)
  return {
    id: t.id,
    issue_id: issueId,
    timestamp: t.timestamp,
    service_id: t.service_id,
    service: svc?.name ?? 'unknown',
    environment: t.environment,
    error_type: 'TestError',
    message: t.message,
    unhandled: false,
    stack: [{ function: 'sendTestEvent', file: 'observeflow-ui', line: 1, in_project: true }],
    causes: [],
    attributes: { source: 'observeflow-ui test event' },
    trace_id: null,
    span_id: null,
    app_version: '',
    hostname: 'observeflow-ui',
    sdk_name: svc ? sdkName(svc.language) : 'custom',
    sdk_version: '0.1.0',
  }
}

/** Events of one issue, newest first. Cursor is the timestamp of the last event. */
export function issueEvents(ctx: Ctx, issueId: string, f: Filters, cursor: string | null, limit: number): Page<ErrorEvent> {
  const m = ctx.model
  const idx = m.issues.findIndex((i) => i.id === issueId)
  if (idx < 0) {
    const tests = ctx.tests.filter((t) => t.kind === 'error').reverse()
    return { items: tests.slice(0, limit).map((t) => testEvent(ctx, t, issueId)), total: tests.length, next_cursor: null }
  }
  const cTs = cursor ? Number(cursor) : Infinity
  const out: Occurrence[] = []
  const [lo, hi] = slotsIn(f.from, Math.min(f.to, cTs + 1))
  let s = hi
  for (let scanned = 0; s >= lo && out.length < limit && scanned < MAX_SCAN * 3; s--, scanned++) {
    const occ = slotOccurrences(m, s, slotSeeds(m, s))
      .filter((o) => o.issue === idx && o.ts < cTs && o.ts <= Date.now() && o.ts >= f.from && envOk(f, o.env))
      .sort((a, b) => b.ts - a.ts)
    out.push(...occ)
  }
  if (s >= lo - 1 && s >= 0) {
    out.push(...slotOccurrences(m, s, slotSeeds(m, s)).filter((o) => o.issue === idx && o.ts < cTs && o.ts <= Date.now() && o.ts >= f.from && envOk(f, o.env)))
  }
  out.sort((a, b) => b.ts - a.ts)
  const page = out.slice(0, limit)
  const more = s >= lo || out.length > limit
  return { items: page.map((o) => buildEvent(ctx, o)), total: -1, next_cursor: more && page.length ? String(page[page.length - 1].ts) : null }
}

export function getEvent(ctx: Ctx, id: string): ErrorEvent | null {
  const p = parseOccurrenceId(id)
  if (!p) return null
  const m = ctx.model
  const o = slotOccurrences(m, p.slot, slotSeeds(m, p.slot)).find((x) => x.id === id)
  return o ? buildEvent(ctx, o) : null
}

// ------------------------------------------------------------------ traces

export interface TraceFilters extends Filters {
  status: '' | 'ok' | 'error'
  min_duration: number
  q: string
}

function summary(m: ProjectModel, slot: number, t: TraceSeed): TraceSummary {
  const rt = m.routes[t.route]
  const spanCount = 3 + (m.services[t.chain[0]].frontend ? 1 : 0) + (t.chain.length - (m.services[t.chain[0]].frontend ? 2 : 1)) * 3 + (rt.external ? 1 : 0)
  return {
    trace_id: traceId(m, slot, t.idx),
    root_service: m.services[t.chain[0]].name,
    root_name: `${rt.method} ${rt.path}`,
    start: new Date(slot * SLOT_MS + t.offset).toISOString(),
    duration_ms: t.duration,
    span_count: spanCount,
    error_count: t.error ? 1 : 0,
    services: t.chain.map((i) => m.services[i].name),
    environment: t.env,
  }
}

export function queryTraces(ctx: Ctx, f: TraceFilters, cursor: string | null, limit: number): Page<TraceSummary> {
  const m = ctx.model
  const cTs = cursor ? Number(cursor.split(':')[0]) : Infinity
  const cId = cursor?.split(':')[1] ?? ''
  const items: TraceSummary[] = []
  const [lo, hi0] = slotsIn(f.from, f.to)
  const hi = Number.isFinite(cTs) ? Math.min(hi0, Math.floor(cTs / SLOT_MS)) : hi0
  const q = f.q.toLowerCase()
  let s = hi
  for (let scanned = 0; s >= lo && items.length < limit && scanned < MAX_SCAN * 2; s--, scanned++) {
    const seeds = slotSeeds(m, s)
    for (let i = seeds.traces.length - 1; i >= 0; i--) {
      const t = seeds.traces[i]
      const ts = s * SLOT_MS + t.offset
      if (ts >= f.to || ts < f.from || ts > Date.now()) continue
      const sm = summary(m, s, t)
      if (ts > cTs || (ts === cTs && sm.trace_id >= cId)) continue
      if (!envOk(f, t.env)) continue
      if (f.service_ids.length && !t.chain.some((c) => f.service_ids.includes(m.services[c].id))) continue
      if (f.status === 'error' && !t.error) continue
      if (f.status === 'ok' && t.error) continue
      if (t.duration < f.min_duration) continue
      if (q && !sm.root_name.toLowerCase().includes(q) && sm.trace_id !== q) continue
      items.push(sm)
    }
  }
  items.sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : a.trace_id < b.trace_id ? 1 : -1))
  const page = items.slice(0, limit)
  const last = page[page.length - 1]
  const more = s >= lo || items.length > limit
  return {
    items: page,
    total: -1,
    next_cursor: more ? (last ? `${Date.parse(last.start)}:${last.trace_id}` : `${s * SLOT_MS + SLOT_MS}:`) : null,
  }
}

export function getTrace(ctx: Ctx, id: string): Trace | null {
  const p = parseTraceId(id)
  const m = ctx.model
  if (!p || p.tag !== m.tag) return null
  const seed = slotSeeds(m, p.slot).traces.find((t) => t.idx === p.idx)
  if (!seed) return null
  const spans = buildSpans(m, p.slot, seed)
  const errors: Trace['errors'] = []
  if (seed.error) {
    const occ = slotOccurrences(m, p.slot, slotSeeds(m, p.slot)).find((o) => o.traceIdx === seed.idx)
    const it = m.issues[seed.issue]
    if (occ) errors.push({ issue_id: it.id, event_id: occ.id, span_id: errorSpanFor(spans, m, seed)?.span_id ?? null, error_type: it.error_type, message: it.message })
  }
  return { trace_id: id, spans, errors }
}

// ------------------------------------------------------------------ metrics & overview

interface Agg {
  requests: number[]
  errors: number[]
  durations: number[][]
}

function aggregate(m: ProjectModel, f: Filters, bucket: number, start: number, nb: number) {
  const perSvc = m.services.map<Agg>(() => ({ requests: new Array(nb).fill(0), errors: new Array(nb).fill(0), durations: Array.from({ length: nb }, () => []) }))
  const [lo, hi] = slotsIn(f.from, f.to)
  for (let s = lo; s <= hi; s++) {
    const b = Math.floor((s * SLOT_MS - start) / bucket)
    if (b < 0 || b >= nb) continue
    for (const t of slotSeeds(m, s).traces) {
      if (!envOk(f, t.env)) continue
      const frontRoot = m.services[t.chain[0]].frontend
      t.chain.forEach((svc, pos) => {
        const a = perSvc[svc]
        a.requests[b]++
        a.durations[b].push(t.duration * serviceShare(pos, frontRoot))
        if (t.error && pos <= t.errorAt) a.errors[b]++
      })
    }
  }
  return perSvc
}

export function metrics(ctx: Ctx, f: Filters): MetricsResponse {
  const m = ctx.model
  const bucket = bucketFor(f.from, f.to, 60)
  const start = Math.floor(f.from / bucket) * bucket
  const nb = Math.max(1, Math.ceil((Math.min(f.to, Date.now()) - start) / bucket))
  const agg = aggregate(m, f, bucket, start, nb)
  const svcs = m.services.map((s, i) => [s, i] as const).filter(([s]) => svcOk(f, s.id))
  const minutes = bucket / SLOT_MS
  const ts = (i: number) => start + i * bucket
  const one = f.service_ids.length === 1 ? svcs[0] : null
  const latency: Series[] = one
    ? ([50, 95, 99] as const).map((p) => ({
        name: `p${p}`,
        points: agg[one[1]].durations.map((d, i) => [ts(i), round(percentile([...d].sort((a, b) => a - b), p), 1)] as [number, number]),
      }))
    : svcs.map(([s, i]) => ({ name: s.name, points: agg[i].durations.map((d, j) => [ts(j), round(percentile([...d].sort((a, b) => a - b), 95), 1)] as [number, number]) }))
  const custom: MetricsResponse['custom'] = []
  const posts = m.routes.map((r, i) => [r, i] as const).filter(([r]) => r.method === 'POST')
  if (posts.length) {
    const counts = posts.map(() => new Array(nb).fill(0))
    const [lo, hi] = slotsIn(f.from, f.to)
    for (let s = lo; s <= hi; s++) {
      const b = Math.floor((s * SLOT_MS - start) / bucket)
      if (b < 0 || b >= nb) continue
      for (const t of slotSeeds(m, s).traces) {
        const k = posts.findIndex(([, i]) => i === t.route)
        if (k >= 0 && !t.error && envOk(f, t.env)) counts[k][b]++
      }
    }
    custom.push({ name: 'business.transactions', unit: 'count', series: posts.map(([r], k) => ({ name: `${r.method} ${r.path}`, points: counts[k].map((v, i) => [ts(i), v] as [number, number]) })) })
  }
  return {
    bucket_ms: bucket,
    request_rate: svcs.map(([s, i]) => ({ name: s.name, points: agg[i].requests.map((v, j) => [ts(j), round(v / minutes, 2)] as [number, number]) })),
    error_rate: svcs.map(([s, i]) => ({ name: s.name, points: agg[i].requests.map((v, j) => [ts(j), v ? round((agg[i].errors[j] / v) * 100, 2) : 0] as [number, number]) })),
    latency,
    cpu: svcs.filter(([s]) => !s.frontend).map(([s]) => ({ name: s.name, points: Array.from({ length: nb }, (_, j) => [ts(j), round(cpuAt(s.id, ts(j)), 1)] as [number, number]) })),
    memory: svcs.filter(([s]) => !s.frontend).map(([s]) => ({ name: s.name, points: Array.from({ length: nb }, (_, j) => [ts(j), round(memoryAt(s.id, ts(j)), 0)] as [number, number]) })),
    custom,
  }
}

function totals(ctx: Ctx, f: Filters): OverviewResponse['totals'] {
  const m = ctx.model
  let traces = 0
  let errTraces = 0
  let requests = 0
  let durSum = 0
  let logs = 0
  let errors = 0
  const [lo, hi] = slotsIn(f.from, f.to)
  for (let s = lo; s <= hi; s++) {
    const seeds = slotSeeds(m, s)
    for (const t of seeds.traces) {
      if (!envOk(f, t.env)) continue
      if (f.service_ids.length && !t.chain.some((c) => f.service_ids.includes(m.services[c].id))) continue
      traces++
      requests += t.chain.length
      durSum += t.duration
      if (t.error) errTraces++
    }
    slotLogCounts(m, s, f, [], (_, n) => (logs += n))
    for (const o of slotOccurrences(m, s, seeds)) {
      if (envOk(f, o.env) && svcOk(f, m.services[m.issues[o.issue].svc].id)) errors++
    }
  }
  return {
    errors,
    error_rate: traces ? round((errTraces / traces) * 100, 2) : 0,
    logs,
    requests,
    avg_response_ms: traces ? round(durSum / traces, 1) : 0,
    traces,
  }
}

export function overview(ctx: Ctx, f: Filters, alerts: AlertEvent[]): OverviewResponse {
  const m = ctx.model
  const bucket = bucketFor(f.from, f.to, 48)
  const start = Math.floor(f.from / bucket) * bucket
  const nb = Math.max(1, Math.ceil((Math.min(f.to, Date.now()) - start) / bucket))
  const agg = aggregate(m, f, bucket, start, nb)
  const ts = (i: number) => start + i * bucket
  const span = f.to - f.from
  const health: ServiceHealth[] = m.services
    .filter((s) => svcOk(f, s.id))
    .map((s) => {
      const i = m.services.indexOf(s)
      const req = agg[i].requests.reduce((a, b) => a + b, 0)
      const err = agg[i].errors.reduce((a, b) => a + b, 0)
      const all = agg[i].durations.flat().sort((a, b) => a - b)
      const rate = req ? (err / req) * 100 : 0
      const p95 = percentile(all, 95)
      const lastSeen = s.since <= Date.now() ? new Date(Math.min(Date.now(), f.to) - 20_000).toISOString() : null
      return {
        service_id: s.id,
        service: s.name,
        language: s.language,
        status: !req ? ('no_data' as const) : rate > 5 ? ('critical' as const) : rate > 2 || p95 > 1500 ? ('degraded' as const) : ('healthy' as const),
        request_count: req,
        error_rate: round(rate, 2),
        p95_ms: round(p95, 1),
        last_seen_at: req ? lastSeen : null,
      }
    })
  const issues = issueList(ctx, f)
  const critical = issues
    .filter((i) => i.status === 'unresolved' && (i.unhandled || i.count > 20))
    .sort((a, b) => (a.last_seen < b.last_seen ? 1 : -1))
    .slice(0, 6)
  // Events sent with "Send test event" count like any other telemetry.
  const withTests = (t: OverviewResponse['totals'], from: number, to: number) => {
    const inRange = ctx.tests.filter((e) => {
      const ts = Date.parse(e.timestamp)
      return ts >= from && ts < to && svcOk(f, e.service_id) && envOk(f, e.environment)
    })
    return { ...t, errors: t.errors + inRange.filter((e) => e.kind === 'error').length, logs: t.logs + inRange.length }
  }
  for (const h of health) {
    const last = ctx.tests.filter((e) => e.service_id === h.service_id).pop()
    if (last && (!h.last_seen_at || last.timestamp > h.last_seen_at)) h.last_seen_at = last.timestamp
  }
  return {
    totals: withTests(totals(ctx, f), f.from, f.to),
    previous: withTests(totals(ctx, { ...f, from: f.from - span, to: f.from }), f.from - span, f.from),
    bucket_ms: bucket,
    requests_series: health.map((h) => ({ name: h.service, points: agg[m.services.findIndex((s) => s.id === h.service_id)].requests.map((v, j) => [ts(j), v] as [number, number]) })),
    errors_series: [
      {
        name: 'errors',
        points: Array.from({ length: nb }, (_, j) => [ts(j), 0] as [number, number]).map(([t]) => {
          let c = 0
          eachOccurrence(m, Math.max(t, f.from), Math.min(t + bucket, f.to), (o) => {
            if (envOk(f, o.env) && svcOk(f, m.services[m.issues[o.issue].svc].id)) c++
          })
          return [t, c] as [number, number]
        }),
      },
    ],
    service_health: health,
    recent_critical_errors: critical,
    recent_alerts: alerts.slice(0, 6),
  }
}

// ------------------------------------------------------------------ usage

export function usageForDay(m: ProjectModel, dayStart: number): { logs: number; errors: number; spans: number; metrics: number } {
  // Samples every 15th slot and scales, which is plenty for a usage chart.
  let logs = 0
  let errors = 0
  let spans = 0
  const step = 15
  const end = Math.min(dayStart + 86_400_000, Date.now())
  const f: Filters = { from: dayStart, to: end, service_ids: [], environments: [] }
  for (let t = dayStart; t < end; t += SLOT_MS * step) {
    const s = Math.floor(t / SLOT_MS)
    const seeds = slotSeeds(m, s)
    slotLogCounts(m, s, f, [], (_, n) => (logs += n * step))
    errors += slotOccurrences(m, s, seeds).length * step
    for (const tr of seeds.traces) spans += (3 + tr.chain.length * 3) * step
  }
  const metricsPoints = Math.round(((end - dayStart) / 10_000) * m.services.length * 12)
  return { logs, errors, spans, metrics: Math.max(0, metricsPoints) }
}

// ------------------------------------------------------------------ alerts

export function alertHistory(m: ProjectModel | null, rules: AlertRule[], from: number, to: number): AlertEvent[] {
  const out: AlertEvent[] = []
  const now = Date.now()
  for (const rule of rules) {
    if (!rule.enabled) continue
    const r = mulberry32(hash32(rule.id))
    const base = Math.floor(SESSION_START / 3_600_000) * 3_600_000
    const n = 2 + Math.floor(r() * 4)
    for (let k = 0; k < n; k++) {
      const at = base - Math.floor((0.1 + r() * 6.8) * 86_400_000)
      const dur = (5 + r() * 40) * 60_000
      out.push(event(rule, `${rule.id}:${k}`, at, at + dur, r))
    }
    // The spiking issue drives the error-rate and latency rules on its service.
    const spike = m?.issues.find((i) => i.spike && m.services[i.svc].id === rule.service_id)?.spike
    if (spike && (rule.type === 'error_rate' || rule.type === 'latency')) {
      const at = spike.center - spike.width * 0.45
      const end = spike.center + spike.width * 0.7
      out.push(event(rule, `${rule.id}:spike`, at, end > now ? null : end, r))
    }
    if (rule.type === 'critical_error' && m) {
      const crit = m.issues.find((i) => i.unhandled && i.firstSeen > SESSION_START - 86_400_000)
      if (crit) out.push(event(rule, `${rule.id}:new`, crit.firstSeen + 120_000, crit.firstSeen + 1_500_000, r))
    }
  }
  return out.filter((e) => Date.parse(e.triggered_at) <= now && Date.parse(e.triggered_at) < to && (e.resolved_at === null || Date.parse(e.resolved_at) >= from)).sort((a, b) => (a.triggered_at < b.triggered_at ? 1 : -1))
}

function event(rule: AlertRule, key: string, at: number, end: number | null, r: () => number): AlertEvent {
  const value =
    rule.type === 'error_rate'
      ? `${(rule.threshold * (1.3 + r() * 2)).toFixed(1)}% errors`
      : rule.type === 'latency'
        ? `p95 ${Math.round(rule.threshold * (1.1 + r() * 0.8))} ms`
        : rule.type === 'availability'
          ? `no data for ${rule.threshold + Math.floor(r() * 10)} min`
          : 'unhandled crash reported'
  return {
    id: stableId('alert:' + key),
    rule_id: rule.id,
    rule_name: rule.name,
    severity: rule.severity,
    state: end === null || end > Date.now() ? 'firing' : 'resolved',
    value,
    triggered_at: new Date(at).toISOString(),
    resolved_at: end === null || end > Date.now() ? null : new Date(end).toISOString(),
  }
}
