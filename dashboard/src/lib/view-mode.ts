import { createContext, useContext } from 'react'
import type { ViewMode } from './voice'

export const ModeContext = createContext<{ mode: ViewMode; setMode: (mode: ViewMode) => void } | null>(null)

export function useViewMode(): { mode: ViewMode; setMode: (mode: ViewMode) => void; guided: boolean } {
  const value = useContext(ModeContext)
  if (!value) throw new Error('useViewMode must be used inside ModeProvider')
  return { ...value, guided: value.mode === 'guided' }
}
