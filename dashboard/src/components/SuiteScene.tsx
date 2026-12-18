import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Edges, OrbitControls } from '@react-three/drei'
import { useRef } from 'react'
import { Vector3, type Mesh } from 'three'
import { latestByZone } from '../lib/format'
import type { Deviation, Reading, ReadingStatus, Zone } from '../lib/types'
import { openDeviation, zoneShortName } from '../lib/voice'

type Vec3 = [number, number, number]

const LAYOUT: Record<string, { position: Vec3; size: Vec3; label: Vec3 }> = {
  'PREP-C': { position: [-3.2, 0.42, -0.2], size: [1.55, 0.84, 1.45], label: [0, 0, 0] },
  'FILL-ROOM': { position: [0.05, 0.58, -0.7], size: [2.45, 1.1, 1.25], label: [0, 0, 0] },
  'FL-02-needle': { position: [-0.62, 0.26, 0.72], size: [1.05, 0.5, 0.9], label: [0, 0, 0] },
  'FL-02-stopper': { position: [0.72, 0.26, 0.72], size: [1.05, 0.5, 0.9], label: [0, 0, 0] },
  'AIRLOCK-B': { position: [2.35, 0.4, 0.05], size: [0.95, 0.76, 1.45], label: [0, 0, 0] },
  'CORRIDOR-D': { position: [-3.2, 0.26, 1.45], size: [1.55, 0.5, 1.05], label: [0, 0, 0] },
}

const WORD: Record<ReadingStatus | 'waiting', string> = {
  OK: 'OK',
  ALERT: 'Warning',
  ACTION: 'Over limit',
  waiting: 'No reading',
}

const COLOR: Record<ReadingStatus | 'waiting', string> = {
  OK: '#1f7a4d',
  ALERT: '#a56b12',
  ACTION: '#9b1c1c',
  waiting: '#8a847a',
}

export default function SuiteScene({
  zones,
  readings,
  deviations,
  onOpen,
  reduceMotion,
}: {
  zones: Zone[]
  readings: Reading[]
  deviations: Deviation[]
  onOpen: (id: string) => void
  reduceMotion: boolean
}) {
  const latest = latestByZone(readings)
  const known = new Set(Object.keys(LAYOUT))
  const placed = zones.filter((zone) => known.has(zone.id))
  const labelRefs = useRef(new Map<string, HTMLElement>())

  return (
    <div className="scene-wrap">
    <Canvas camera={{ position: [7.6, 6.6, 8.4], fov: 28 }} dpr={[1, 1.5]}>
      <color attach="background" args={['#e7e3db']} />
      <ambientLight intensity={0.95} color="#f7f4ef" />
      <hemisphereLight args={['#f7f4ef', '#d4cfc6', 0.45]} />
      <directionalLight position={[4, 9, 5]} intensity={0.5} color="#ffffff" />
      {zones.filter((zone) => known.has(zone.id)).map((zone) => (
        <ZoneBox
          key={zone.id}
          zone={zone}
          layout={LAYOUT[zone.id]}
          status={latest.get(zone.id)?.status ?? 'waiting'}
          deviation={openDeviation(deviations, zone.id)}
          onOpen={onOpen}
          reduceMotion={reduceMotion}
        />
      ))}
      <LabelProjector zoneIds={placed.map((zone) => zone.id)} refs={labelRefs} />
      <OrbitControls
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minPolarAngle={0.72}
        maxPolarAngle={1.12}
        minDistance={9.5}
        maxDistance={15}
        target={[-0.35, 0.35, 0.35]}
      />
    </Canvas>
    <div className="scene-labels">
      {placed.map((zone) => {
        const status = latest.get(zone.id)?.status ?? 'waiting'
        const deviation = openDeviation(deviations, zone.id)
        const label = zoneShortName(zone)
        const content = <>{label} <span className="zone-word" data-status={status}>· {WORD[status]}</span></>
        return (
          <div
            key={zone.id}
            className="zone-label"
            ref={(el) => {
              if (el) labelRefs.current.set(zone.id, el)
              else labelRefs.current.delete(zone.id)
            }}
          >
            {deviation ? (
              <button type="button" className="zone-float" onClick={() => onOpen(deviation.id)} aria-label={`${label}, grade ${zone.grade}`}>
                {content}
              </button>
            ) : (
              <strong className="zone-float" title={`Grade ${zone.grade}`}>{content}</strong>
            )}
          </div>
        )
      })}
    </div>
    </div>
  )
}

const scratch = new Vector3()

// Projects each box's top-centre to screen space every frame and moves its DOM label there.
function LabelProjector({ zoneIds, refs }: { zoneIds: string[]; refs: { current: Map<string, HTMLElement> } }) {
  const { camera, size } = useThree()
  useFrame(() => {
    for (const id of zoneIds) {
      const el = refs.current.get(id)
      const layout = LAYOUT[id]
      if (!el || !layout) continue
      scratch.set(layout.position[0], layout.position[1] + layout.size[1] / 2 + 0.18, layout.position[2]).project(camera)
      const x = ((scratch.x + 1) / 2) * size.width
      const y = ((1 - scratch.y) / 2) * size.height
      el.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
      el.style.zIndex = String(Math.round((1 - scratch.z) * 1000))
    }
  })
  return null
}

function ZoneBox({
  zone: _zone,
  layout,
  status,
  deviation,
  onOpen,
  reduceMotion,
}: {
  zone: Zone
  layout: { position: Vec3; size: Vec3; label: Vec3 }
  status: ReadingStatus | 'waiting'
  deviation: Deviation | undefined
  onOpen: (id: string) => void
  reduceMotion: boolean
}) {
  const ref = useRef<Mesh>(null)
  const homeY = layout.position[1]

  useFrame((state) => {
    if (!ref.current) return
    if (status !== 'ACTION' || reduceMotion) {
      ref.current.position.y = homeY
      return
    }
    ref.current.position.y = homeY + Math.sin(state.clock.elapsedTime * 0.7) * 0.028
  })

  function open() {
    if (deviation) onOpen(deviation.id)
  }

  return (
    <mesh
      ref={ref}
      position={layout.position}
      onClick={(event) => {
        event.stopPropagation()
        open()
      }}
      onPointerOver={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.target instanceof HTMLElement) event.nativeEvent.target.style.cursor = deviation ? 'pointer' : ''
      }}
      onPointerOut={(event) => {
        if (event.nativeEvent.target instanceof HTMLElement) event.nativeEvent.target.style.cursor = ''
      }}
    >
      <boxGeometry args={layout.size} />
      <meshStandardMaterial
        color={COLOR[status]}
        roughness={0.82}
        metalness={0}
        emissive={status === 'ACTION' ? '#9b1c1c' : '#000000'}
        emissiveIntensity={status === 'ACTION' ? 0.22 : 0}
      />
      <Edges threshold={20} color="#1c1b19" lineWidth={1} />
    </mesh>
  )
}
