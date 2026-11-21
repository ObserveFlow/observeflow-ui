import type { ApiErrorBody } from '@/types/api'
import { ApiError } from './errors'

export { ApiError }

export type ApiMode = 'mock' | 'http'

export const API_MODE: ApiMode = import.meta.env.VITE_API_MODE === 'http' ? 'http' : 'mock'
const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

export type Query = Record<string, string | number | boolean | null | undefined | Array<string | number>>

export interface RequestOptions {
  query?: Query
  body?: unknown
  signal?: AbortSignal
}

/** Serializes a query object; arrays become comma-separated, empty values are dropped. */
export function toSearch(query?: Query): string {
  if (!query) return ''
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue
    if (Array.isArray(v)) {
      if (v.length) params.set(k, v.join(','))
    } else params.set(k, String(v))
  }
  const s = params.toString()
  return s ? `?${s}` : ''
}

type Transport = (method: string, path: string, opts: RequestOptions) => Promise<unknown>

/**
 * Talks to observeflow-server. Authentication uses the server's HTTP-only
 * session cookie, so the UI never handles tokens itself.
 */
const httpTransport: Transport = async (method, path, opts) => {
  const res = await fetch(`${BASE_URL}${path}${toSearch(opts.query)}`, {
    method,
    credentials: 'include',
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  })
  if (res.status === 204) return undefined
  const text = await res.text()
  const data = text ? JSON.parse(text) : undefined
  if (!res.ok) {
    const e = (data as ApiErrorBody | undefined)?.error
    throw new ApiError(res.status, e?.code ?? 'http_error', e?.message ?? res.statusText, e?.fields)
  }
  return data
}

let transport: Transport = httpTransport

if (API_MODE === 'mock') {
  // Loaded lazily so the mock backend is not bundled into http-mode builds' main chunk.
  const ready = import('@/services/mock/server').then((m) => m.mockTransport)
  transport = async (method, path, opts) => (await ready)(method, path, opts)
}

async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  return (await transport(method, path, opts)) as T
}

export const api = {
  request: <T>(method: string, path: string, body?: unknown) => request<T>(method, path, { body }),
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => request<T>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, { body }),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
  delete: <T = void>(path: string) => request<T>('DELETE', path),
}
