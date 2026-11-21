import { useState } from 'react'
import { ApiError, errorMessage } from '@/services/api/errors'

/** Runs a form action and keeps its error and field errors. */
export function useSubmit<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})
  const run = async (...args: A): Promise<{ ok: true; value: R } | { ok: false; value?: undefined }> => {
    setBusy(true)
    setError(null)
    setFields({})
    try {
      return { ok: true, value: await fn(...args) }
    } catch (e) {
      setError(errorMessage(e))
      if (e instanceof ApiError && e.fields) setFields(e.fields)
      return { ok: false }
    } finally {
      setBusy(false)
    }
  }
  return { run, busy, error, fields, setError }
}
