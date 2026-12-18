import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { isRlsError } from '../lib/rls'
import { supabase, supabaseConfigError } from '../lib/supabase'
import type { CallRoom, Deviation, DeviationStatus, Limit, Reading, Zone } from '../lib/types'

export type LiveState = 'connecting' | 'live' | 'offline'

type DashboardState = {
  zones: Zone[]
  limits: Limit[]
  readings: Reading[]
  deviations: Deviation[]
  loading: boolean
  error: string | null
  rlsBlocked: boolean
  emptySuspectedRls: boolean
  live: LiveState
  flashId: string | null
  callRoom: CallRoom | null
  sign: (id: string, status: Extract<DeviationStatus, 'approved' | 'rejected'>, signedBy: string) => Promise<string | null>
}

export function useDashboard(): DashboardState {
  const [zones, setZones] = useState<Zone[]>([])
  const [limits, setLimits] = useState<Limit[]>([])
  const [readings, setReadings] = useState<Reading[]>([])
  const [deviations, setDeviations] = useState<Deviation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(supabaseConfigError)
  const [rlsBlocked, setRlsBlocked] = useState(false)
  const [emptySuspectedRls, setEmptySuspectedRls] = useState(false)
  const [live, setLive] = useState<LiveState>('connecting')
  const [flashId, setFlashId] = useState<string | null>(null)
  const [callRoom, setCallRoom] = useState<CallRoom | null>(null)

  const refreshCallRoom = useCallback(async () => {
    if (!supabase) return
    const roomRes = await supabase
      .from('call_rooms')
      .select('*')
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
    if (roomRes.error) return
    const row = ((roomRes.data ?? [])[0] as CallRoom | undefined) ?? null
    setCallRoom(row)
  }, [])

  const load = useCallback(async () => {
    if (!supabase) {
      setLoading(false)
      setError(supabaseConfigError)
      setLive('offline')
      return
    }
    const [zoneRes, limitRes, readingRes, deviationRes] = await Promise.all([
      supabase.from('zones').select('*').order('id'),
      supabase.from('limits').select('*').order('grade'),
      supabase.from('readings').select('*').order('taken_at', { ascending: false }).limit(400),
      supabase.from('deviations').select('*').order('created_at', { ascending: false }).limit(100),
    ])
    const failure = zoneRes.error ?? limitRes.error ?? readingRes.error ?? deviationRes.error
    if (failure) {
      setError(failure.message)
      setRlsBlocked(isRlsError(failure))
      setLoading(false)
      return
    }
    const nextZones = (zoneRes.data ?? []) as Zone[]
    setZones(nextZones)
    setLimits((limitRes.data ?? []) as Limit[])
    setReadings((readingRes.data ?? []) as Reading[])
    setDeviations((deviationRes.data ?? []) as Deviation[])
    setError(null)
    setRlsBlocked(false)
    setEmptySuspectedRls(nextZones.length === 0)
    setLoading(false)
    await refreshCallRoom()
  }, [refreshCallRoom])

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (!cancelled) void load()
    }, 0)

    const client = supabase
    if (!client) {
      return () => {
        cancelled = true
        window.clearTimeout(timer)
      }
    }

    const channel = client
      .channel('sterivox-dashboard')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'readings' }, (payload) => {
        setReadings((prev) => applyReading(prev, payload as RealtimePostgresChangesPayload<Reading>))
        if (payload.eventType === 'INSERT') {
          const row = payload.new as Reading
          setFlashId(`reading-${row.id}`)
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_rooms' }, (payload) => {
        applyCallRoom(payload as RealtimePostgresChangesPayload<CallRoom>, setCallRoom)
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deviations' }, (payload) => {
        setDeviations((prev) => applyDeviation(prev, payload as RealtimePostgresChangesPayload<Deviation>))
        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
          const row = payload.new as Deviation
          setFlashId(`deviation-${row.id}`)
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setLive('live')
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setLive('offline')
        else setLive('connecting')
      })

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      void client.removeChannel(channel)
    }
  }, [load])

  useEffect(() => {
    if (live === 'live') return
    const poll = window.setInterval(() => void load(), 8000)
    return () => window.clearInterval(poll)
  }, [live, load])

  useEffect(() => {
    const poll = window.setInterval(() => void refreshCallRoom(), 4000)
    return () => window.clearInterval(poll)
  }, [refreshCallRoom])

  const sign = useCallback(
    async (id: string, status: Extract<DeviationStatus, 'approved' | 'rejected'>, signedBy: string) => {
      if (!supabase) return supabaseConfigError ?? 'Supabase is not configured.'
      const signed_at = new Date().toISOString()
      const patch = { status, signed_by: signedBy, signed_at }
      const { data, error: updateError } = await supabase
        .from('deviations')
        .update(patch)
        .eq('id', id)
        .select('*')
      if (updateError) {
        if (isRlsError(updateError)) setRlsBlocked(true)
        return updateError.message
      }
      const row = (data ?? [])[0] as Deviation | undefined
      if (!row) {
        setRlsBlocked(true)
        return 'Sign-off did not update a row. The anon key needs an update policy on deviations.'
      }
      setDeviations((prev) => prev.map((item) => (item.id === id ? row : item)))
      return null
    },
    [],
  )

  return {
    zones,
    limits,
    readings,
    deviations,
    loading,
    error,
    rlsBlocked,
    emptySuspectedRls,
    live,
    flashId,
    callRoom,
    sign,
  }
}

function applyCallRoom(payload: RealtimePostgresChangesPayload<CallRoom>, setRoom: Dispatch<SetStateAction<CallRoom | null>>) {
  if (payload.eventType === 'DELETE') {
    const id = payload.old.id
    setRoom((prev) => (prev && prev.id === id ? null : prev))
    return
  }
  const row = payload.new
  if (!row || typeof row.room_name !== 'string') return
  if (row.status === 'active') {
    setRoom(row)
    return
  }
  setRoom((prev) => (prev && prev.room_name === row.room_name ? null : prev))
}

function applyReading(prev: Reading[], payload: RealtimePostgresChangesPayload<Reading>): Reading[] {
  if (payload.eventType === 'DELETE') {
    const id = payload.old.id
    return prev.filter((row) => row.id !== id)
  }
  const row = payload.new
  if (!row || typeof row.id !== 'number') return prev
  const without = prev.filter((item) => item.id !== row.id)
  return [row, ...without].sort((a, b) => (a.taken_at < b.taken_at ? 1 : -1))
}

function applyDeviation(prev: Deviation[], payload: RealtimePostgresChangesPayload<Deviation>): Deviation[] {
  if (payload.eventType === 'DELETE') {
    const id = payload.old.id
    return prev.filter((row) => row.id !== id)
  }
  const row = payload.new
  if (!row?.id) return prev
  const without = prev.filter((item) => item.id !== row.id)
  return [row, ...without].sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
}
