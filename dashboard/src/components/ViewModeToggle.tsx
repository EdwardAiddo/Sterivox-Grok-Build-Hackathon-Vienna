import { useRef } from 'react'
import { useViewMode } from '../lib/view-mode'
import type { ViewMode } from '../lib/voice'
import { gsap, useGSAP } from './gsap'

export function ViewModeToggle() {
  const { mode, setMode } = useViewMode()
  const root = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLSpanElement>(null)

  useGSAP(() => {
    const track = root.current
    const marker = thumb.current
    if (!track || !marker) return
    const travel = track.clientWidth / 2 - 6
    const mm = gsap.matchMedia()
    mm.add(
      {
        reduce: '(prefers-reduced-motion: reduce)',
        motion: '(prefers-reduced-motion: no-preference)',
      },
      (context) => {
        gsap.to(marker, {
          x: mode === 'expert' ? travel : 0,
          duration: context.conditions?.reduce ? 0 : 0.38,
          ease: 'sterivox',
          overwrite: 'auto',
        })
      },
    )
    return () => mm.revert()
  }, { scope: root, dependencies: [mode] })

  return (
    <div ref={root} className="mode-switch" role="group" aria-label="How the suite is explained">
      <span ref={thumb} className="mode-thumb" aria-hidden="true" />
      <ModeButton mode="guided" current={mode} onSelect={setMode} />
      <ModeButton mode="expert" current={mode} onSelect={setMode} />
    </div>
  )
}

function ModeButton({
  mode,
  current,
  onSelect,
}: {
  mode: ViewMode
  current: ViewMode
  onSelect: (mode: ViewMode) => void
}) {
  const label = mode === 'guided' ? 'Guided' : 'Expert'
  return (
    <button type="button" aria-pressed={current === mode} onClick={() => onSelect(mode)}>
      {label}
    </button>
  )
}
