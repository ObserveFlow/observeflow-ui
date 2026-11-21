import type {
  AlertRule,
  ApiKey,
  AuditEntry,
  DevMail,
  Environment,
  Invitation,
  NotificationDestination,
  Organization,
  Project,
  Role,
  Service,
  User,
} from '@/types/api'

// The control-plane store of the in-browser mock backend. It is persisted to
// localStorage so that what you create survives reloads. Telemetry is not
// stored here; it is generated on demand (see telemetry.ts).

export type StoredUser = User & { password_hash: string }
export type StoredProject = Omit<Project, 'service_count'>
export type StoredService = Omit<Service, 'environments' | 'last_seen_at'> & {
  /** When set, synthetic traffic is generated for this service from this time. */
  traffic_since: string | null
}
// service (a name) and legacy are derived when keys are returned.
export type StoredApiKey = Omit<ApiKey, 'service' | 'legacy'> & { hash: string; legacy?: boolean }
export type StoredInvitation = Invitation & { token: string }

export interface Token {
  token: string
  kind: 'verify' | 'reset'
  user_id: string
  expires_at: string
}

export interface MemberRow {
  id: string
  organization_id: string
  user_id: string
  role: Role
  joined_at: string
}

/** Events sent with "Send test event"; stand-ins for real SDK traffic. */
export interface TestEvent {
  id: string
  project_id: string
  service_id: string
  environment: string
  kind: 'log' | 'error'
  timestamp: string
  message: string
}

export interface DB {
  version: number
  initialized: boolean
  public_signup: boolean
  users: StoredUser[]
  sessions: Array<{ token: string; user_id: string; created_at: string }>
  tokens: Token[]
  orgs: Organization[]
  members: MemberRow[]
  invitations: StoredInvitation[]
  projects: StoredProject[]
  services: StoredService[]
  environments: Environment[]
  api_keys: StoredApiKey[]
  rules: AlertRule[]
  destinations: NotificationDestination[]
  issue_state: Record<string, { status: 'unresolved' | 'resolved' | 'ignored'; assignee_id: string | null }>
  audit: AuditEntry[]
  mail: DevMail[]
  test_events: TestEvent[]
}

export const DB_VERSION = 3
const KEY = 'of.mock.db'
const SESSION_KEY = 'of.mock.session'

export function emptyDB(): DB {
  return {
    version: DB_VERSION,
    initialized: false,
    public_signup: true,
    users: [],
    sessions: [],
    tokens: [],
    orgs: [],
    members: [],
    invitations: [],
    projects: [],
    services: [],
    environments: [],
    api_keys: [],
    rules: [],
    destinations: [],
    issue_state: {},
    audit: [],
    mail: [],
    test_events: [],
  }
}

let cache: DB | null = null

export function loadDB(seed: () => DB): DB {
  if (cache) return cache
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as DB
      if (parsed.version === DB_VERSION) {
        cache = parsed
        return cache
      }
    }
  } catch {
    // Storage unavailable or corrupt: fall through to a fresh seed.
  }
  cache = seed()
  saveDB()
  return cache
}

export function saveDB() {
  if (!cache) return
  try {
    localStorage.setItem(KEY, JSON.stringify(cache))
  } catch {
    // Quota or private mode: keep working in memory.
  }
}

export function replaceDB(db: DB) {
  cache = db
  saveDB()
}

export function getSessionToken(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY)
  } catch {
    return null
  }
}

export function setSessionToken(token: string | null) {
  try {
    if (token) localStorage.setItem(SESSION_KEY, token)
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    // ignore
  }
}
