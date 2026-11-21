import { X } from 'lucide-react'
import { useState } from 'react'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { LANGUAGES } from '@/components/ui/domain'
import { cn, slugify } from '@/lib/utils'
import type { Language } from '@/types/api'
import type { NewService } from './api'

export const COMMON_ENVS = ['production', 'staging', 'development']

export function emptyService(): NewService {
  return { name: '', description: '', language: 'go', framework: '', environments: ['production'] }
}

/** Fields for a new service: name, language, framework and environments. */
export function ServiceFields({ value, onChange, errors = {} }: { value: NewService; onChange: (v: NewService) => void; errors?: Record<string, string> }) {
  const [customEnv, setCustomEnv] = useState('')
  const lang = LANGUAGES.find((l) => l.value === value.language)!
  const addCustom = () => {
    const env = slugify(customEnv)
    if (env && !value.environments.includes(env)) onChange({ ...value, environments: [...value.environments, env] })
    setCustomEnv('')
  }
  const toggleEnv = (e: string) => onChange({ ...value, environments: value.environments.includes(e) ? value.environments.filter((x) => x !== e) : [...value.environments, e] })
  return (
    <div className="flex flex-col gap-4">
      <Field label="Service name" htmlFor="svc-name" error={errors.name} hint={value.name && slugify(value.name) !== value.name ? `Saved as “${slugify(value.name)}”` : 'Lowercase, e.g. booking-api. SDKs report this name.'}>
        <Input id="svc-name" value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} placeholder="booking-api" autoFocus />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Language" htmlFor="svc-lang" hint="Used for setup instructions only; ingestion accepts any language.">
          <NativeSelect id="svc-lang" value={value.language} onChange={(e) => onChange({ ...value, language: e.target.value as Language, framework: '' })}>
            {LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Framework" htmlFor="svc-fw" hint="Optional.">
          <Input id="svc-fw" list="svc-fw-list" value={value.framework} onChange={(e) => onChange({ ...value, framework: e.target.value })} placeholder={lang.frameworks[0] ?? 'none'} />
          <datalist id="svc-fw-list">
            {lang.frameworks.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </Field>
      </div>
      <Field label="Environments" error={errors.environments} hint="Each environment gets its own ingestion key.">
        <div className="flex flex-wrap gap-2">
          {[...new Set([...COMMON_ENVS, ...value.environments])].map((e) => {
            const on = value.environments.includes(e)
            return (
              <button
                key={e}
                type="button"
                onClick={() => toggleEnv(e)}
                aria-pressed={on}
                className={cn('inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-[13px]', on ? 'border-primary bg-info-soft text-info-text' : 'border-border-strong text-fg-secondary hover:bg-surface-2')}
              >
                {e}
                {on && !COMMON_ENVS.includes(e) && <X className="size-3" />}
              </button>
            )
          })}
          <Input
            value={customEnv}
            onChange={(e) => setCustomEnv(e.target.value)}
            onKeyDown={(e) => {
              // Enter adds the environment instead of submitting the surrounding form.
              if (e.key !== 'Enter') return
              e.preventDefault()
              addCustom()
            }}
            onBlur={addCustom}
            placeholder="+ custom"
            className="h-7 w-28 rounded-full text-[13px]"
            aria-label="Add a custom environment"
          />
        </div>
      </Field>
    </div>
  )
}
