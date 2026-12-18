import { formatCount } from './format'
import type { Deviation, DeviationStatus, Grade, Limit, Reading, ReadingStatus, Zone } from './types'

export type ViewMode = 'guided' | 'expert'
export type MarkStatus = ReadingStatus | DeviationStatus | 'waiting'

const SHORT_NAME: Record<string, string> = {
  'FL-02-needle': 'Needle zone',
  'FL-02-stopper': 'Stopper bowl',
  'FILL-ROOM': 'Fill room',
  'AIRLOCK-B': 'Airlock',
  'PREP-C': 'Prep',
  'CORRIDOR-D': 'Corridor',
}

const EXPERT_STATUS: Record<MarkStatus, string> = {
  OK: 'OK',
  ALERT: 'ALERT',
  ACTION: 'ACTION',
  open: 'Open',
  draft_ready: 'Draft ready',
  approved: 'Approved',
  rejected: 'Rejected',
  waiting: 'Waiting',
}

const GUIDED_STATUS: Record<MarkStatus, string> = {
  OK: 'Within limit',
  ALERT: 'Early warning',
  ACTION: 'Too many particles',
  open: 'Investigation open',
  draft_ready: 'Draft ready',
  approved: 'Approved',
  rejected: 'Not approved',
  waiting: 'No reading yet',
}

export const GLOSSARY = [
  {
    id: 'grade-a',
    term: 'Grade A',
    text: 'The cleanest air in a sterile fill, used where the product is open.',
  },
  {
    id: 'annex-1',
    term: 'Annex 1',
    text: 'The EU GMP rulebook that sets how clean the air must be for sterile medicines.',
  },
  {
    id: 'half-micron',
    term: '0.5 µm',
    text: 'A particle half a micrometre across, the size used for the main air limit.',
  },
  {
    id: 'deviation',
    term: 'Deviation',
    text: 'A recorded break from the approved process that quality assurance must investigate.',
  },
  {
    id: 'capa',
    term: 'CAPA',
    text: 'The fix for this event, plus the change that keeps it from happening again.',
  },
] as const

export function statusLabel(status: MarkStatus, mode: ViewMode): string {
  return mode === 'guided' ? GUIDED_STATUS[status] : EXPERT_STATUS[status]
}

export function statusTone(status: MarkStatus): string {
  if (status === 'OK' || status === 'approved') return 'ok'
  if (status === 'ALERT' || status === 'draft_ready') return 'alert'
  if (status === 'ACTION' || status === 'rejected') return 'action'
  if (status === 'open') return 'open'
  return 'waiting'
}

export function zoneShortName(zone: Zone | undefined, fallback = 'This room'): string {
  if (!zone) return fallback
  return SHORT_NAME[zone.id] ?? zone.name
}

export function gradeSentence(grade: Grade): string {
  if (grade === 'A') return GLOSSARY[0].text
  if (grade === 'B') return 'The air class surrounding Grade A while the fill line is running.'
  if (grade === 'C') return 'A preparation room, held cleaner than the corridor and less strict than the fill.'
  return 'The corridor class, the least strict air in this suite.'
}

export function excursionHeadline(
  zone: Zone | undefined,
  reading: Reading | undefined,
  limit: Limit | undefined,
): string | null {
  if (!reading) return null
  const name = zoneShortName(zone, reading.zone_id)
  const count = formatCount(reading.um_0_5)
  const cap = limit?.action_0_5um
  if (cap == null) return `${name}: ${count} particles`
  const pct = Math.round((Math.abs(reading.um_0_5 - cap) / cap) * 100)
  if (reading.um_0_5 > cap) return `${name}: ${count} particles, limit ${formatCount(cap)} → ${pct}% over`
  if (reading.status === 'ALERT') {
    return `${name}: ${count} particles, limit ${formatCount(cap)} → ${pct}% under the action limit`
  }
  return `${name}: ${count} particles, limit ${formatCount(cap)} → within limit`
}

export function deviationHeadline(
  deviation: Deviation,
  zone: Zone | undefined,
  reading: Reading | undefined,
  limit: Limit | undefined,
): string {
  return excursionHeadline(zone, reading, limit) ?? `${zoneShortName(zone, deviation.zone_id)}: investigation open`
}

export function navLabel(screen: 'live' | 'deviations' | 'readings' | 'limits', mode: ViewMode): string {
  if (mode === 'expert') {
    return { live: 'Live', deviations: 'Deviations', readings: 'Readings', limits: 'Limits' }[screen]
  }
  return { live: 'Suite', deviations: 'Investigations', readings: 'Air checks', limits: 'Air limits' }[screen]
}

export function liveLabel(state: 'live' | 'connecting' | 'offline', mode: ViewMode): string {
  if (mode === 'expert') {
    return { live: 'Realtime connected', connecting: 'Connecting', offline: 'Polling' }[state]
  }
  return { live: 'Live updates', connecting: 'Connecting', offline: 'Checking again shortly' }[state]
}

export function liveTip(state: 'live' | 'connecting' | 'offline', mode: ViewMode): string {
  if (mode === 'expert') {
    return {
      live: 'The channel is subscribed. Readings and deviations arrive as they are written.',
      connecting: 'Opening the realtime channel.',
      offline: 'The channel is down. The suite refreshes on a short poll.',
    }[state]
  }
  return {
    live: 'New air checks and investigations show up as soon as they are saved.',
    connecting: 'Opening the live connection.',
    offline: 'The live connection is down. The suite checks again every few seconds.',
  }[state]
}

export function openDeviation(deviations: Deviation[], zoneId: string): Deviation | undefined {
  return (
    deviations.find((item) => item.zone_id === zoneId && (item.status === 'open' || item.status === 'draft_ready')) ??
    deviations.find((item) => item.zone_id === zoneId)
  )
}
