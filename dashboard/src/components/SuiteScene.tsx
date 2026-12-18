import { Canvas, useFrame } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import { useRef } from 'react'
import type { Mesh, MeshStandardMaterial } from 'three'
import { latestByZone } from '../lib/format'
import type { Deviation, Reading, ReadingStatus, Zone } from '../lib/types'
import { openDeviation, zoneShortName } from '../lib/voice'

type Vec3 = [number, number, number]

const LAYOUT: Record<string, { position: Vec3; size: Vec3 }> = {
  'PREP-C': { position: [-3.35, 0.45, -0.15], size: [1.7, 0.9, 1.7] },
  'FILL-ROOM': { position: [0.05, 0.62, -0.55], size: [2.7, 1.24, 1.45] },
  'FL-02-needle': { position: [-0.58, 0.28, 0.85], size: [1.15, 0.56, 1.05] },
  'FL-02-stopper': { position: [0.72, 0.28, 0.85], size: [1.15, 0.56, 1.05] },
  'AIRLOCK-B': { position: [2.45, 0.42, 0.15], size: [1.05, 0.84, 1.7] },
  'CORRIDOR-D': { position: [-3.35, 0.28, 1.6], size: [1.7, 0.56, 1.25] },
}

function labelShift(id: string): number {
  if (id === 'FL-02-needle') return -0.72
  if (id === 'FL-02-stopper') return 0.72
  return 0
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
  const extras = zones.filter((zone) => !known.has(zone.id))

  return (
    <Canvas camera={{ position: [9.2, 7.6, 9.8], fov: 30 }} dpr={[1, 1.5]}>
      <color attach="background" args={['#203832']} />
      <hemisphereLight args={['#eef7f4', '#1a2e28', 0.55]} />
      <ambientLight intensity={0.5} />
      <directionalLight position={[5, 8, 4]} intensity={1.25} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0.45]} receiveShadow>
        <planeGeometry args={[10.5, 6.4]} />
        <meshStandardMaterial color="#2a443d" roughness={0.95} />
      </mesh>
      <gridHelper args={[10.5, 21, '#3f5f56', '#33504a']} position={[0, 0.005, 0.45]} />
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
      {extras.map((zone, index) => (
        <ZoneBox
          key={zone.id}
          zone={zone}
          layout={{ position: [-3.2 + index * 1.7, 0.3, 2.7], size: [1.4, 0.6, 1] }}
          status={latest.get(zone.id)?.status ?? 'waiting'}
          deviation={openDeviation(deviations, zone.id)}
          onOpen={onOpen}
          reduceMotion={reduceMotion}
        />
      ))}
      <OrbitControls
        autoRotate={false}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minPolarAngle={0.55}
        maxPolarAngle={1.2}
        minDistance={6}
        maxDistance={20}
        target={[0, 0.25, 0.4]}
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
  layout: { position: Vec3; size: Vec3 }
  status: ReadingStatus | 'waiting'
  deviation: Deviation | undefined
  onOpen: (id: string) => void
  reduceMotion: boolean
}) {
  const ref = useRef<Mesh>(null)
  const label = zoneShortName(zone)

  useFrame((state) => {
    const material = ref.current?.material
    if (!material || Array.isArray(material)) return
    const standard = material as MeshStandardMaterial
    if (status !== 'ACTION' || reduceMotion) {
      standard.emissiveIntensity = status === 'ACTION' ? 0.35 : 0
      return
    }
    standard.emissiveIntensity = 0.22 + Math.sin(state.clock.elapsedTime * 2.4) * 0.28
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
        emissive={status === 'ACTION' ? '#9b1c1c' : '#000000'}
        emissiveIntensity={status === 'ACTION' ? 0.35 : 0}
      />
      <Html position={[labelShift(zone.id), layout.size[1] / 2 + 0.42, 0]} center distanceFactor={8.5} zIndexRange={[8, 0]}>
        <div className="zone-float">
          {deviation ? (
            <button type="button" onClick={open}>
              {label}
            </button>
          ) : (
            <strong>{label}</strong>
          )}
          <span>Grade {zone.grade}</span>
        </div>
      </Html>
    </mesh>
  )
}
