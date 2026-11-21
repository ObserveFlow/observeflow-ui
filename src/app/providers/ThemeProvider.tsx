import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

export type ThemeChoice = 'light' | 'dark' | 'system'
const Ctx = createContext<{ theme: ThemeChoice; setTheme: (t: ThemeChoice) => void } | null>(null)

function read(): ThemeChoice {
  try {
    const t = localStorage.getItem('of.theme')
    return t === 'light' || t === 'dark' ? t : 'system'
  } catch {
    return 'system'
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, set] = useState<ThemeChoice>(read)
  const setTheme = useCallback((t: ThemeChoice) => {
    set(t)
    try {
      if (t === 'system') localStorage.removeItem('of.theme')
      else localStorage.setItem('of.theme', t)
    } catch {
      // ignore
    }
    if (t === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = t
  }, [])
  return <Ctx.Provider value={{ theme, setTheme }}>{children}</Ctx.Provider>
}

export function useTheme() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useTheme outside ThemeProvider')
  return c
}
