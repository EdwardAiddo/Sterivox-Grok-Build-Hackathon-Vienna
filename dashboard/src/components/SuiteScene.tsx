import { Canvas, useFrame } from '@react-three/fiber'
import { Edges, Html, OrbitControls } from '@react-three/drei'
import { useRef } from 'react'
import type { Mesh } from 'three'
import { latestByZone } from '../lib/format'
import type { Deviation, Reading, ReadingStatus, Zone } from '../lib/types'
import { openDeviation, zoneShortName } from '../lib/voice'

type Vec3 = [number, number, number]

const LAYOUT: Record<string, { position: Vec3; size: Vec3; label: Vec3 }> = {
  'PREP-C': { position: [-3.2, 0.42, -0.2], size: [1.55, 0.84, 1.45], label: [0, 0.72, 0] },
  'FILL-ROOM': { position: [0.05, 0.58, -0.7], size: [2.45, 1.1, 1.25], label: [0, 0.92, 0] },
  'FL-02-needle': { position: [-0.62, 0.26, 0.72], size: [1.05, 0.5, 0.9], label: [-0.95, 0.58, 0.15] },
  'FL-02-stopper': { position: [0.72, 0.26, 0.72], size: [1.05, 0.5, 0.9], label: [0.95, 0.58, 0.15] },
  'AIRLOCK-B': { position: [2.35, 0.4, 0.05], size: [0.95, 0.76, 1.45], label: [0.15, 0.7, 0] },
  'CORRIDOR-D': { position: [-3.2, 0.26, 1.45], size: [1.55, 0.5, 1.05], label: [0, 0.58, 0.2] },
}

const COLOR: Record<ReadingStatus | 'waiting', string> = {
  OK: '#1f7a4d',
  ALERT: '#a56b12',
  ACTION: '#9b1c1c',
  waiting: '#5c7268',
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

  return (
    <Canvas camera={{ position: [7.6, 6.6, 8.4], fov: 28 }} dpr={[1, 1.5]}>
      <color attach="background" args={['#1a2e28']} />
      <ambientLight intensity={0.88} color="#f4fbf8" />
      <hemisphereLight args={['#f4fbf8', '#1a2e28', 0.38]} />
      <directionalLight position={[4, 9, 5]} intensity={0.42} color="#f7faf8" />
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
  )
}

function ZoneBox({
  zone,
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
  const label = zoneShortName(zone)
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
        emissiveIntensity={status === 'ACTION' ? 0.16 : 0}
      />
      <Edges threshold={20} color="#e7f3ee" lineWidth={1} />
      <Html position={layout.label} center distanceFactor={12} zIndexRange={[12, 0]} wrapperClass="zone-label">
        {deviation ? (
          <button type="button" className="zone-float" onClick={open} aria-label={`${label}, grade ${zone.grade}`}>
            {label}
          </button>
        ) : (
          <strong className="zone-float" title={`Grade ${zone.grade}`}>{label}</strong>
        )}
      </Html>
    </mesh>
  )
}
