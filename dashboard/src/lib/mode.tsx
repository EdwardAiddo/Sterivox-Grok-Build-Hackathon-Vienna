import { useEffect, useState, type ReactNode } from 'react'
import type { ViewMode } from './voice'
import { ModeContext } from './view-mode'

const KEY = 'sterivox-view-mode'

function readMode(): ViewMode {
  try {
    return localStorage.getItem(KEY) === 'expert' ? 'expert' : 'guided'
  } catch {
    return 'guided'
  }
}

export function ModeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ViewMode>(readMode)

  useEffect(() => {
    try {
      localStorage.setItem(KEY, mode)
    } catch {
      /* private mode can refuse storage; the choice still holds for this visit */
    }
  }, [mode])

  return <ModeContext.Provider value={{ mode, setMode }}>{children}</ModeContext.Provider>
}
