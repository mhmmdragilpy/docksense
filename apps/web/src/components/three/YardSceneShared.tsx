import { Component, type ReactNode, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { containerSpec, ISO_668 } from './isoSpec';
import { createYardApronTexture } from './textures';

export type CameraPreset = 'iso' | 'top' | 'tier' | 'focus';

/**
 * ErrorBoundary WebGL agar halaman tetap aman bila GPU/driver browser tidak mendukung WebGL.
 */
export class WebGLBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

/** Memastikan Canvas frameloop="demand" selalu merender ulang setelah Environment & tekstur siap. */
function SceneWakeup() {
  const { invalidate } = useThree();
  useEffect(() => {
    invalidate();
    const raf = requestAnimationFrame(() => invalidate());
    const t1 = window.setTimeout(() => invalidate(), 120);
    const t2 = window.setTimeout(() => invalidate(), 360);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [invalidate]);
  return null;
}

/**
 * Pencahayaan fisik berbasis Environment + Lightformer prosedural (100% offline, tanpa unduh HDRI)
 * + directional sun shadow + ContactShadows agar tumpukan peti kemas tampak "menapak" di beton.
 */
export function TerminalLighting({ shadowSpan = 65 }: { shadowSpan?: number }) {
  return (
    <>
      <SceneWakeup />
      <color attach="background" args={['#131924']} />
      <fog attach="fog" args={['#131924', shadowSpan * 1.9, shadowSpan * 4.2]} />

      <hemisphereLight args={['#c8dff5', '#1d2534', 0.55]} />
      <directionalLight
        position={[shadowSpan * 0.55, shadowSpan * 0.78, shadowSpan * 0.45]}
        intensity={1.95}
        color="#fff6e8"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-shadowSpan}
        shadow-camera-right={shadowSpan}
        shadow-camera-top={shadowSpan}
        shadow-camera-bottom={-shadowSpan}
        shadow-camera-near={1}
        shadow-camera-far={shadowSpan * 3}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-shadowSpan * 0.5, shadowSpan * 0.35, -shadowSpan * 0.4]} intensity={0.45} color="#93c5fd" />

      <Environment resolution={128} frames={1}>
        {/* Langit pelabuhan atas */}
        <Lightformer form="rect" intensity={1.5} color="#dbeafe" scale={[40, 40, 1]} position={[0, 18, 0]} rotation={[Math.PI / 2, 0, 0]} />
        {/* Sorot kunci hangat dari kanan depan */}
        <Lightformer form="rect" intensity={2.4} color="#fff3df" scale={[24, 12, 1]} position={[22, 10, 16]} target={[0, 0, 0]} />
        {/* Fill cahaya dingin dari sisi pelabuhan belakang */}
        <Lightformer form="rect" intensity={1.1} color="#7dd3fc" scale={[28, 10, 1]} position={[-22, 8, -14]} target={[0, 0, 0]} />
        {/* Pantulan lantai beton halus */}
        <Lightformer form="rect" intensity={0.4} color="#334155" scale={[50, 50, 1]} position={[0, -6, 0]} rotation={[-Math.PI / 2, 0, 0]} />
      </Environment>

      <ContactShadows
        position={[0, 0.015, 0]}
        opacity={0.55}
        scale={shadowSpan * 1.6}
        blur={1.8}
        far={16}
        resolution={512}
        frames={1}
        color="#05080f"
      />
    </>
  );
}

/**
 * Lantai beton Container Yard ber-marka slot (Bay × Row), jalur truk, curb pembatas,
 * dan penanda portal arah GATE #1 di sisi kiri (-X).
 */
export function YardApronSlab({
  bays,
  rows,
  blockId,
}: {
  bays: number;
  rows: number;
  blockId: string;
}) {
  const slabW = bays * ISO_668.BAY_PITCH + 14;
  const slabD = rows * ISO_668.ROW_PITCH + 10;

  const apronTex = useMemo(() => createYardApronTexture(bays, rows, blockId), [bays, rows, blockId]);
  const prevApronRef = useRef<THREE.CanvasTexture | null>(null);
  useEffect(() => {
    if (prevApronRef.current && prevApronRef.current !== apronTex) {
      prevApronRef.current.dispose();
    }
    prevApronRef.current = apronTex;
    apronTex.needsUpdate = true;
  }, [apronTex]);

  const gateX = -slabW / 2 + 1.4;

  return (
    <group>
      {/* Pelat lantai beton utama */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[slabW, slabD]} />
        <meshStandardMaterial map={apronTex} roughness={0.86} metalness={0.06} />
      </mesh>

      {/* Dasar bawah beton (3 cm di bawah permukaan agar bebas z-fighting) */}
      <mesh position={[0, -0.38, 0]} receiveShadow>
        <boxGeometry args={[slabW + 0.4, 0.7, slabD + 0.4]} />
        <meshStandardMaterial color="#111620" roughness={0.95} metalness={0.05} />
      </mesh>

      {/* Penanda gerbang (Gate #1 bollard & portal rendah di sisi -X) */}
      <group position={[gateX, 0, 0]}>
        {[-slabD * 0.34, slabD * 0.34].map((bz, idx) => (
          <group key={idx} position={[0, 0, bz]}>
            {/* Tiang portal kuning keselamatan */}
            <mesh position={[0, 1.4, 0]} castShadow>
              <cylinderGeometry args={[0.14, 0.16, 2.8, 12]} />
              <meshStandardMaterial color="#eab308" metalness={0.45} roughness={0.4} />
            </mesh>
            {/* Basis beton tiang */}
            <mesh position={[0, 0.18, 0]}>
              <boxGeometry args={[0.55, 0.36, 0.55]} />
              <meshStandardMaterial color="#334155" roughness={0.85} />
            </mesh>
            {/* Lampu suar hijau kecil (Gate active) */}
            <mesh position={[0, 2.88, 0]}>
              <sphereGeometry args={[0.13, 12, 12]} />
              <meshStandardMaterial color="#34d399" emissive="#10b981" emissiveIntensity={1.6} />
            </mesh>
          </group>
        ))}
        {/* Garis ambang beton sisi gerbang */}
        <mesh position={[0.45, 0.04, 0]}>
          <boxGeometry args={[0.22, 0.08, slabD * 0.74]} />
          <meshStandardMaterial color="#10b981" roughness={0.5} metalness={0.2} />
        </mesh>
      </group>

      {/* Hamparan tanah/aspal pelabuhan luas di sekitar blok */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.71, 0]}>
        <planeGeometry args={[slabW * 5, slabD * 5]} />
        <meshStandardMaterial color="#0f141e" roughness={0.96} metalness={0.02} />
      </mesh>
    </group>
  );
}

/**
 * Spreader RTG (Rubber-Tyred Gantry) teleskopik kuning-industri di atas kontainer yang sedang diturunkan.
 * Lebar otomatis menyesuaikan 20ft vs 40ft ISO 668.
 */
export function GantrySpreader3D({
  position,
  size,
  active = true,
}: {
  position: [number, number, number];
  size: number;
  active?: boolean;
}) {
  if (!active) return null;
  const spec = containerSpec(size);
  const L = spec.length;
  const W = spec.width;
  const H = spec.height;
  // Posisi spreader tepat di atas atap kontainer
  const baseY = H / 2 + 0.32;
  const cableH = 11;

  return (
    <group position={position}>
      {/* Balok utama spreader kuning keselamatan */}
      <mesh position={[0, baseY, 0]} castShadow>
        <boxGeometry args={[L - 0.05, 0.48, 0.92]} />
        <meshStandardMaterial color="#f5b31a" emissive="#784f00" emissiveIntensity={0.28} metalness={0.45} roughness={0.35} />
      </mesh>
      {/* Rel tengah teleskopik abu-abu baja */}
      <mesh position={[0, baseY + 0.3, 0]} castShadow>
        <boxGeometry args={[L * 0.6, 0.3, 1.25]} />
        <meshStandardMaterial color="#273142" metalness={0.68} roughness={0.36} />
      </mesh>
      {/* Palang ujung spreader (headblocks) di kiri & kanan */}
      {[-1, 1].map((sx) => (
        <group key={sx} position={[sx * (L / 2 - 0.14), baseY - 0.08, 0]}>
          <mesh castShadow>
            <boxGeometry args={[0.46, 0.5, W + 0.24]} />
            <meshStandardMaterial color="#f5b31a" emissive="#784f00" emissiveIntensity={0.25} metalness={0.45} roughness={0.38} />
          </mesh>
          {/* Penjepit twist-lock sudut (flippers) */}
          {[-1, 1].map((sz) => (
            <mesh key={sz} position={[0, -0.24, sz * (W / 2 - 0.02)]}>
              <boxGeometry args={[0.28, 0.24, 0.26]} />
              <meshStandardMaterial color="#1e2430" metalness={0.78} roughness={0.32} />
            </mesh>
          ))}
        </group>
      ))}
      {/* 4 Kabel baja hoist vertikal ke atas */}
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`c-${sx}-${sz}`} position={[sx * (L * 0.22), baseY + 0.4 + cableH / 2, sz * 0.44]}>
            <cylinderGeometry args={[0.045, 0.045, cableH, 8]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.8} roughness={0.25} />
          </mesh>
        )),
      )}
    </group>
  );
}

/**
 * Pengendali kamera + OrbitControls dengan transisi preset halus yang otomatis berhenti
 * (ramah frameloop="demand" agar GPU diam 0% saat tidak digerakkan).
 */
export function CameraRig({
  preset,
  presetVersion,
  defaultPos,
  defaultTarget,
  focusTarget,
  maxDist = 140,
}: {
  preset: CameraPreset;
  presetVersion: number;
  defaultPos: [number, number, number];
  defaultTarget: [number, number, number];
  focusTarget?: [number, number, number];
  maxDist?: number;
}) {
  const { camera, invalidate } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const goalPos = useRef(new THREE.Vector3(...defaultPos));
  const goalTarget = useRef(new THREE.Vector3(...defaultTarget));
  const animating = useRef(false);
  const initialized = useRef(false);

  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    const t = focusTarget ?? defaultTarget;
    let nextPos: [number, number, number] = defaultPos;
    let nextTarget: [number, number, number] = defaultTarget;

    if (preset === 'top') {
      const span = Math.max(24, Math.hypot(defaultPos[0], defaultPos[2]) * 1.15);
      nextPos = [defaultTarget[0], span * 1.15, defaultTarget[2] + 0.01];
      nextTarget = defaultTarget;
    } else if (preset === 'tier') {
      const dist = Math.max(22, Math.hypot(defaultPos[0], defaultPos[2]) * 0.85);
      nextPos = [t[0] + dist * 0.12, 5.2, t[2] + dist];
      nextTarget = [t[0], 3.8, t[2]];
    } else if (preset === 'focus' && focusTarget) {
      nextPos = [focusTarget[0] + 14.5, focusTarget[1] + 9.2, focusTarget[2] + 15.5];
      nextTarget = [focusTarget[0], focusTarget[1] + 0.5, focusTarget[2]];
    } else {
      nextPos = defaultPos;
      nextTarget = defaultTarget;
    }

    goalPos.current.set(...nextPos);
    goalTarget.current.set(...nextTarget);

    if (!initialized.current || reducedMotion) {
      initialized.current = true;
      camera.position.copy(goalPos.current);
      if (controlsRef.current) {
        controlsRef.current.target.copy(goalTarget.current);
        controlsRef.current.update();
      }
      animating.current = false;
      invalidate();
      return;
    }

    animating.current = true;
    invalidate();
  }, [preset, presetVersion, defaultPos, defaultTarget, focusTarget, camera, invalidate, reducedMotion]);

  useFrame((_, delta) => {
    if (!animating.current || !controlsRef.current) return;
    const alpha = 1 - Math.exp(-7 * Math.min(delta, 0.05));
    camera.position.lerp(goalPos.current, alpha);
    controlsRef.current.target.lerp(goalTarget.current, alpha);
    controlsRef.current.update();

    if (
      camera.position.distanceTo(goalPos.current) < 0.06 &&
      controlsRef.current.target.distanceTo(goalTarget.current) < 0.06
    ) {
      camera.position.copy(goalPos.current);
      controlsRef.current.target.copy(goalTarget.current);
      controlsRef.current.update();
      animating.current = false;
    } else {
      invalidate();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      maxPolarAngle={Math.PI / 2 - 0.05}
      minPolarAngle={0.08}
      minDistance={8}
      maxDistance={maxDist}
      onStart={() => {
        animating.current = false;
      }}
      onChange={() => invalidate()}
    />
  );
}
