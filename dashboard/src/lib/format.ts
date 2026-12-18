import type { Cause, CapaItem, Reading } from './types'

export function formatCount(value: number): string {
  return new Intl.NumberFormat('en-US').format(value)
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 90) return `${seconds} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 90) return `${minutes} min`
  const hours = Math.round(minutes / 60)
  return `${hours} h`
}

export function latestByZone(readings: Reading[]): Map<string, Reading> {
  const map = new Map<string, Reading>()
  for (const reading of readings) {
    const prev = map.get(reading.zone_id)
    if (!prev || reading.taken_at > prev.taken_at) map.set(reading.zone_id, reading)
  }
  return map
}

export function normalizeCauses(raw: unknown): Cause[] {
  if (raw == null) return []
  if (typeof raw === 'string') return raw.trim() ? [{ label: raw.trim() }] : []
  if (Array.isArray(raw)) {
    return raw.map((item, index) => causeFrom(item, index))
  }
  if (typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>).map(([key, value], index) => {
      const cause = causeFrom(value, index)
      if (cause.label.startsWith('Cause ')) cause.label = key
      return cause
    })
  }
  return []
}

function causeFrom(item: unknown, index: number): Cause {
  if (typeof item === 'string') return { label: item }
  if (!item || typeof item !== 'object') return { label: `Cause ${index + 1}` }
  const record = item as Record<string, unknown>
  const label = stringField(record, ['title', 'hypothesis', 'cause', 'name', 'label']) ?? `Cause ${index + 1}`
  const likelihood = stringField(record, ['likelihood', 'rank', 'confidence', 'probability'])
  const detail = stringField(record, ['detail', 'rationale', 'why', 'evidence', 'summary', 'note'])
  return { label, likelihood: likelihood ?? undefined, detail: detail ?? undefined }
}

export function normalizeCapa(raw: unknown): CapaItem[] {
  if (raw == null) return []
  if (typeof raw === 'string') return raw.trim() ? [{ kind: 'Action', text: raw.trim() }] : []
  if (Array.isArray(raw)) {
    return raw.flatMap((item) => {
      if (typeof item === 'string') return [{ kind: 'Action', text: item }]
      if (!item || typeof item !== 'object') return []
      const record = item as Record<string, unknown>
      const kind = stringField(record, ['type', 'kind', 'category']) ?? 'Action'
      const text = stringField(record, ['action', 'text', 'description', 'detail', 'preventive', 'corrective'])
      return text ? [{ kind: titleCase(kind), text }] : []
    })
  }
  if (typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>).flatMap(([key, value]) => {
      if (typeof value === 'string') return [{ kind: titleCase(key), text: value }]
      if (Array.isArray(value)) {
        return normalizeCapa(value).map((item) => ({
          kind: item.kind === 'Action' ? titleCase(key) : item.kind,
          text: item.text,
        }))
      }
      if (value && typeof value === 'object') {
        return normalizeCapa(value).map((item) => ({
          kind: item.kind === 'Action' ? titleCase(key) : `${titleCase(key)} · ${item.kind}`,
          text: item.text,
        }))
      }
      return []
    })
  }
  return []
}

export function likelihoodWidth(likelihood: string | undefined): number {
  if (!likelihood) return 40
  const text = likelihood.toLowerCase()
  if (text.includes('unlikely') || text.includes('low')) return 18
  if (text.includes('possible') || text.includes('medium')) return 52
  if (text.includes('likely') || text.includes('high')) return 88
  const numeric = Number(text.replace('%', ''))
  if (!Number.isNaN(numeric)) return Math.max(8, Math.min(100, numeric > 1 ? numeric : numeric * 100))
  return 40
}

function stringField(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number') return String(value)
  }
  return null
}

function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function splitReport(markdown: string | null): { title: string | null; body: string } {
  if (!markdown?.trim()) return { title: null, body: '' }
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const index = lines.findIndex((line) => line.startsWith('# '))
  if (index === -1) return { title: null, body: markdown.trim() }
  const title = lines[index].slice(2).trim()
  lines.splice(index, 1)
  return { title, body: lines.join('\n').trim() }
}
