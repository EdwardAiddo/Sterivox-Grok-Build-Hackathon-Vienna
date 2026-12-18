import { useRef, useState, type FormEvent } from 'react'
import {
  isTrackReference,
  LiveKitRoom,
  RoomAudioRenderer,
  useRoomContext,
  useTracks,
  VideoTrack,
  type TrackReference,
} from '@livekit/components-react'
import { Track } from 'livekit-client'
import { gsap, useGSAP } from './gsap'

const TOKEN_URL = 'http://localhost:8790/token'

type Connection = {
  serverUrl: string
  participantToken: string
  roomName: string
}

type RoleLabel = 'Operator' | 'QA' | 'Sterivox'

function qaIdentity(name: string): string | null {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/^qa-/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!base) return null
  return `qa-${base}`.slice(0, 48)
}

function roleLabel(identity: string): RoleLabel {
  const id = identity.toLowerCase()
  if (id.startsWith('qa-')) return 'QA'
  if (id.startsWith('operator')) return 'Operator'
  return 'Sterivox'
}

const RANK: Record<RoleLabel, number> = { Operator: 0, Sterivox: 1, QA: 2 }

export function CleanroomCall({ roomName, onClose }: { roomName: string | null; onClose: () => void }) {
  const panelRef = useRef<HTMLElement>(null)
  const [name, setName] = useState(() => {
    try {
      return window.localStorage.getItem('sterivox-qa-name') ?? ''
    } catch {
      return ''
    }
  })
  const [details, setDetails] = useState<Connection | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  useGSAP(
    () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      gsap.fromTo(panelRef.current, { autoAlpha: 0, y: 18 }, { autoAlpha: 1, y: 0, duration: 0.45, ease: 'power3.out' })
    },
    { scope: panelRef },
  )

  async function join(event: FormEvent) {
    event.preventDefault()
    if (!roomName) return
    const identity = qaIdentity(name)
    if (!identity) {
      setError('Enter the QA name that should appear on the call.')
      return
    }
    setPending(true)
    setError(null)
    try {
      window.localStorage.setItem('sterivox-qa-name', name.trim())
    } catch {
      // Storage can be blocked. The name still goes on this token.
    }
    try {
      const response = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'qa', identity, name: name.trim(), roomName }),
      })
      const payload = (await response.json().catch(() => null)) as { error?: string; serverUrl?: string; participantToken?: string; roomName?: string } | null
      if (!response.ok || !payload?.serverUrl || !payload.participantToken) {
        setError(payload?.error ?? 'Could not join the cleanroom call.')
        return
      }
      setDetails({ serverUrl: payload.serverUrl, participantToken: payload.participantToken, roomName: payload.roomName ?? roomName })
    } catch {
      setError('The token server on port 8790 did not answer. Start it from operator-ui with npm run token-server.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="call-layer">
      <section className="call-panel" ref={panelRef} role="dialog" aria-modal="true" aria-label="Cleanroom call">
        <header className="call-head">
          <h2>Cleanroom call</h2>
          <p>{roomName ?? 'Waiting for the operator'}</p>
        </header>
        {details ? (
          <LiveKitRoom
            className="call-room"
            serverUrl={details.serverUrl}
            token={details.participantToken}
            connect
            audio
            video
            onError={() => setError('The call dropped. End it and join again.')}
          >
            <CallStage onClose={onClose} />
            <RoomAudioRenderer />
          </LiveKitRoom>
        ) : (
          <form className="call-join" onSubmit={(event) => void join(event)}>
            {roomName ? (
              <>
                <label>
                  QA name
                  <input
                    type="text"
                    name="qa-name"
                    autoComplete="name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Your name"
                    required
                  />
                </label>
                <p className="hint">You join as qa-{qaIdentity(name)?.slice(3) || '…'}, after the operator.</p>
              </>
            ) : (
              <p>The operator has not opened the room yet. It shows up here once their session is live.</p>
            )}
            {error ? <p className="form-error" role="alert">{error}</p> : null}
            <button className="btn primary" type="submit" disabled={!roomName || pending}>
              {pending ? 'Joining' : 'Join with camera and mic'}
            </button>
            <button className="call-end" type="button" onClick={onClose}>
              End call
            </button>
          </form>
        )}
        {details && error ? <p className="form-error call-error" role="alert">{error}</p> : null}
      </section>
    </div>
  )
}

function CallStage({ onClose }: { onClose: () => void }) {
  const room = useRoomContext()
  const cameras = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false })
  const screens = useTracks([Track.Source.ScreenShare], { onlySubscribed: false })

  const tiles = cameras
    .map((camera) => {
      const identity = camera.participant.identity
      const screen = screens.find((item) => item.participant.identity === identity && isTrackReference(item))
      const track = screen && isTrackReference(screen) ? screen : isTrackReference(camera) ? camera : null
      return { identity, label: roleLabel(identity), track }
    })
    .sort((a, b) => RANK[a.label] - RANK[b.label] || a.identity.localeCompare(b.identity))

  async function end() {
    await room.disconnect()
    onClose()
  }

  return (
    <>
      <div className="call-grid">
        {tiles.length === 0 ? <p className="call-empty">Connecting to the room.</p> : null}
        {tiles.map((tile) => (
          <figure className="call-tile" key={tile.identity} data-role={tile.label}>
            {tile.track ? <VideoTrack trackRef={tile.track as TrackReference} muted playsInline /> : <div className="call-off">Camera off</div>}
            <figcaption>{tile.label}</figcaption>
          </figure>
        ))}
      </div>
      <button className="call-end" type="button" onClick={() => void end()}>
        End call
      </button>
    </>
  )
}
