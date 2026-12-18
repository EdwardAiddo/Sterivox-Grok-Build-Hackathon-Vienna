export type Grade = 'A' | 'B' | 'C' | 'D'
export type ReadingStatus = 'OK' | 'ALERT' | 'ACTION'
export type DeviationStatus = 'open' | 'draft_ready' | 'approved' | 'rejected'

export type Zone = {
  id: string
  name: string
  grade: Grade
  room: string
}

export type Limit = {
  grade: Grade
  alert_0_5um: number | null
  action_0_5um: number | null
  action_5um: number | null
}

export type Reading = {
  id: number
  zone_id: string
  um_0_5: number
  um_5: number
  status: ReadingStatus
  operator_id: string
  source: string
  taken_at: string
}

export type Deviation = {
  id: string
  reading_id: number | null
  zone_id: string
  status: DeviationStatus
  operator_statement: string | null
  report_markdown: string | null
  root_causes: unknown
  capa: unknown
  batch_decision: string | null
  signed_by: string | null
  signed_at: string | null
  created_at: string
}

export type CallRoom = {
  id: number
  room_name: string
  status: 'active' | 'ended'
  created_at: string
  updated_at?: string
}

export type Cause = {
  label: string
  likelihood?: string
  detail?: string
}

export type CapaItem = {
  kind: string
  text: string
}
