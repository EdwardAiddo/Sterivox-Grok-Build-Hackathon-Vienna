import { getSvgPath } from 'figma-squircle'

const SELECTOR = [
  '.plate',
  '.banner',
  '.readout',
  '.room',
  '.now-strip',
  '.glossary-chip',
  '.status-pill',
  '.dialog-content',
  '.call-panel',
  '.call-tile',
  '.view-toggle',
  '.mode-switch',
  '.badge',
  '.btn',
  '.join-call',
  '.state',
  '.preview',
  '.share-button',
  '.session-button',
  '.talk-button',
  '.mic-chip',
  '.guide-step',
  '.session-error',
].join(',')

/** Clip to a Figma squircle where `corner-shape` is missing. No-op in current Chromium. */
export function attachSquircles(root: ParentNode | null) {
  if (!root) return () => {}
  if (typeof CSS !== 'undefined' && CSS.supports('corner-shape', 'squircle')) return () => {}

  const paint = () => {
    root.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => {
      const box = el.getBoundingClientRect()
      if (box.width < 4 || box.height < 4) return
      const radius = Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 14
      const d = getSvgPath({
        width: box.width,
        height: box.height,
        cornerRadius: Math.min(radius, box.width / 2, box.height / 2),
        cornerSmoothing: 0.8,
      })
      el.style.clipPath = `path('${d}')`
    })
  }

  paint()
  const ro = new ResizeObserver(() => paint())
  root.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => ro.observe(el))
  window.addEventListener('resize', paint)
  return () => {
    ro.disconnect()
    window.removeEventListener('resize', paint)
  }
}
