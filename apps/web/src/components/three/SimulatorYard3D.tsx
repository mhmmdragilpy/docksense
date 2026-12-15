import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Edges } from '@react-three/drei';
import { Box, Layers, RotateCcw, ShieldAlert } from 'lucide-react';
import type { Cluster, CompareInput, CompareResult } from '../../lib/types';
import { ContainerMesh3D } from './ContainerMesh3D';
import {
  BLOCK_GATE_INFO,
  CLUSTER_HEX,
  containerSpec,
  ISO_668,
  slotToWorld,
  type VisualMode,
} from './isoSpec';
import { createCalloutBadgeTexture } from './textures';
import {
  CameraRig,
  GantrySpreader3D,
  TerminalLighting,
  WebGLBoundary,
  YardApronSlab,
  type CameraPreset,
} from './YardSceneShared';

interface ContextContainer {
  id: string;
  containerNumber: string;
  size: 20 | 40;
  weightTon: number;
  shippingLine: string;
  cluster: Cluster;
  kprotoCluster: number;
  dwellHours: number;
  bay: number;
  row: number;
  tier: number;
  rehandlingBlocker?: boolean;
}

const STAGE_BAYS = 4;
const STAGE_ROWS = 3;

/**
 * Membangkitkan kontainer tetangga yang realistis di mini-blok 4×3×4.
 * Tumpukan belakang (Row 1–2) dibuat lebih tinggi daripada depan agar kontainer target
 * di baris depan/tengah selalu terlihat 100% jelas tanpa terhalang kamera isometrik.
 */
function buildStageContext(
  targetBay: number,
  targetRow: number,
  targetTier: number,
  targetZone: Cluster,
  compareManual: boolean,
): ContextContainer[] {
  const items: ContextContainer[] = [
    // Bay 1 (belakang — dekat gate)
    { id: 'bg-1', containerNumber: 'MSKU3011204', size: 40, weightTon: 26.5, shippingLine: 'MSKU', cluster: 'SLOW', kprotoCluster: 2, dwellHours: 78.4, bay: 1, row: 1, tier: 1 },
    { id: 'bg-2', containerNumber: 'OOLU6190442', size: 40, weightTon: 23.1, shippingLine: 'OOLU', cluster: 'MEDIUM', kprotoCluster: 1, dwellHours: 39.2, bay: 1, row: 1, tier: 2 },
    { id: 'bg-3', containerNumber: 'CMAU2084119', size: 20, weightTon: 21.4, shippingLine: 'CMAU', cluster: 'FAST', kprotoCluster: 0, dwellHours: 25.8, bay: 1, row: 1, tier: 3 },
    // Bay 2 (baris belakang)
    { id: 'bg-4', containerNumber: 'TEMU5109823', size: 40, weightTon: 27.8, shippingLine: 'TEMU', cluster: 'SLOW', kprotoCluster: 2, dwellHours: 82.0, bay: 2, row: 1, tier: 1 },
    { id: 'bg-5', containerNumber: 'HLXU8820194', size: 40, weightTon: 24.0, shippingLine: 'HLXU', cluster: 'MEDIUM', kprotoCluster: 1, dwellHours: 41.5, bay: 2, row: 1, tier: 2 },
    { id: 'bg-6', containerNumber: 'MSCU1184720', size: 20, weightTon: 20.6, shippingLine: 'MSCU', cluster: 'SLOW', kprotoCluster: 2, dwellHours: 74.6, bay: 2, row: 2, tier: 1 },
    // Bay 3
    { id: 'bg-7', containerNumber: 'TCLU4901283', size: 40, weightTon: 29.2, shippingLine: 'TCLU', cluster: 'SLOW', kprotoCluster: 2, dwellHours: 91.2, bay: 3, row: 1, tier: 1 },
    { id: 'bg-8', containerNumber: 'CMAU9033418', size: 40, weightTon: 22.8, shippingLine: 'CMAU', cluster: 'MEDIUM', kprotoCluster: 1, dwellHours: 38.0, bay: 3, row: 1, tier: 2 },
    { id: 'bg-9', containerNumber: 'MSKU7741029', size: 20, weightTon: 19.5, shippingLine: 'MSKU', cluster: 'FAST', kprotoCluster: 0, dwellHours: 24.3, bay: 3, row: 2, tier: 1 },
    // Bay 4 (sisi kanan)
    { id: 'bg-10', containerNumber: 'ONEU5520911', size: 40, weightTon: 28.4, shippingLine: 'ONEU', cluster: 'SLOW', kprotoCluster: 2, dwellHours: 88.5, bay: 4, row: 1, tier: 1 },
    { id: 'bg-11', containerNumber: 'COSU2149087', size: 40, weightTon: 24.7, shippingLine: 'COSU', cluster: 'SLOW', kprotoCluster: 2, dwellHours: 73.1, bay: 4, row: 2, tier: 1 },
  ];

  // Jaga jalur pandang kamera (+Z) ke slot target tetap 100% bersih tanpa halangan
  const filtered = items.filter((c) => {
    if (c.bay === targetBay && c.row >= targetRow) return false;
    return true;
  });

  if (!compareManual) {
    // Tambahkan tumpukan penyangga LIFO di bawah targetTier agar tidak melayang & menunjukkan urutan C2 -> C1 -> C0
    for (let t = 1; t < targetTier; t++) {
      const belowCluster: Cluster = targetZone === 'FAST' ? (t === 1 ? 'SLOW' : 'MEDIUM') : 'SLOW';
      filtered.push({
        id: `support-${t}`,
        containerNumber: t === 1 ? 'TCLU9044112' : 'CMAU6612098',
        size: 40,
        weightTon: 27.6 - t * 2.1,
        shippingLine: t === 1 ? 'TCLU' : 'CMAU',
        cluster: belowCluster,
        kprotoCluster: belowCluster === 'SLOW' ? 2 : 1,
        dwellHours: belowCluster === 'SLOW' ? 79.4 : 42.1,
        bay: targetBay,
        row: targetRow,
        tier: t,
      });
    }
  } else {
    // Mode "Risiko Manual (Acak)": kontainer target ditaruh di Tier 1 lalu ditindih 2 kontainer Long-Dwell (C2)!
    filtered.push(
      {
        id: 'manual-block-1',
        containerNumber: 'TCLU8840123',
        size: 40,
        weightTon: 26.8,
        shippingLine: 'TCLU',
        cluster: 'SLOW',
        kprotoCluster: 2,
        dwellHours: 86.2,
        bay: targetBay,
        row: targetRow,
        tier: 2,
        rehandlingBlocker: true,
      },
      {
        id: 'manual-block-2',
        containerNumber: 'OOLU7102948',
        size: 40,
        weightTon: 25.1,
        shippingLine: 'OOLU',
        cluster: 'SLOW',
        kprotoCluster: 2,
        dwellHours: 94.7,
        bay: targetBay,
        row: targetRow,
        tier: 3,
        rehandlingBlocker: true,
      },
    );
  }

  return filtered;
}

/**
 * Billboard label koordinat 3D murni berbasis Sprite (tanpa DOM portal <Html>),
 * menghilangkan error React 19 synchronous root unmount secara permanen.
 */
function SlotCalloutSprite({
  position,
  title,
  subtitle,
  tone,
}: {
  position: [number, number, number];
  title: string;
  subtitle: string;
  tone: 'accent' | 'danger' | 'safe';
}) {
  const tex = useMemo(() => createCalloutBadgeTexture(title, subtitle, tone), [title, subtitle, tone]);
  const prevTexRef = useRef<THREE.CanvasTexture | null>(null);
  useEffect(() => {
    if (prevTexRef.current && prevTexRef.current !== tex) prevTexRef.current.dispose();
    prevTexRef.current = tex;
    tex.needsUpdate = true;
  }, [tex]);

  return (
    <group position={position}>
      {/* Garis tiang penunjuk tipis ke atas tumpukan */}
      <mesh position={[0, -0.9, 0]}>
        <cylinderGeometry args={[0.025, 0.025, 1.5, 6]} />
        <meshBasicMaterial color={tone === 'danger' ? '#f87171' : tone === 'safe' ? '#34d399' : '#60a5fa'} />
      </mesh>
      <sprite scale={[9.6, 1.85, 1]}>
        <spriteMaterial map={tex} transparent depthTest={false} />
      </sprite>
    </group>
  );
}

/**
 * Kontainer hero dengan animasi crane-drop halus menuju slot rekomendasi.
 */
function AnimatedHeroPlacement({
  input,
  result,
  targetWorld,
  mode,
  dropSeed,
  compareManual,
}: {
  input: CompareInput;
  result?: CompareResult;
  targetWorld: [number, number, number];
  mode: VisualMode;
  dropSeed: number;
  compareManual: boolean;
}) {
  const { invalidate } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const progressRef = useRef(1);

  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const hoverHeight = 9.0;
  const spec = containerSpec(input.size);
  const cluster: Cluster = result?.kproto?.zone ?? result?.regression.triage_label ?? 'FAST';
  const kprotoCluster = result?.kproto?.cluster_id ?? null;
  const dwellHours = result?.regression.lightgbm_quantile.q50_h ?? null;
  const accentColor = compareManual ? '#ef4444' : CLUSTER_HEX[cluster].edge;

  useEffect(() => {
    progressRef.current = reducedMotion || compareManual ? 1 : 0;
    if (groupRef.current) {
      const startY = progressRef.current < 1 ? targetWorld[1] + hoverHeight : targetWorld[1];
      groupRef.current.position.set(targetWorld[0], startY, targetWorld[2]);
    }
    invalidate();
  }, [dropSeed, targetWorld[0], targetWorld[1], targetWorld[2], compareManual, reducedMotion, invalidate]);

  useFrame((_, delta) => {
    if (!groupRef.current || progressRef.current >= 1) return;
    progressRef.current = Math.min(1, progressRef.current + Math.min(delta, 0.05) * 1.2);
    const ease = 1 - Math.pow(1 - progressRef.current, 3);
    const y = targetWorld[1] + hoverHeight * (1 - ease);
    groupRef.current.position.set(targetWorld[0], y, targetWorld[2]);
    invalidate();
  });

  return (
    <group>
      {/* Suar lantai slot target di permukaan beton */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[targetWorld[0], 0.03, targetWorld[2]]}>
        <planeGeometry args={[spec.length + 0.55, spec.width + 0.55]} />
        <meshBasicMaterial color={accentColor} transparent opacity={0.3} />
      </mesh>
      <mesh position={[targetWorld[0], 0.05, targetWorld[2]]}>
        <boxGeometry args={[spec.length + 0.55, 0.04, spec.width + 0.55]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        <Edges color={accentColor} lineWidth={2.2} />
      </mesh>

      {/* Kontainer target + Spreader RTG */}
      <group ref={groupRef} position={targetWorld}>
        <ContainerMesh3D
          containerNumber={input.containerNumber}
          size={input.size}
          weightTon={input.weightTon}
          shippingLine={input.shippingLine}
          doctype={input.jobDelDoctype}
          cluster={cluster}
          kprotoCluster={kprotoCluster}
          dwellHours={dwellHours}
          mode={mode}
          highlighted
          highlightColor={accentColor}
        />
        <GantrySpreader3D position={[0, 0, 0]} size={input.size} active={!compareManual} />
      </group>
    </group>
  );
}

export function SimulatorYard3D({
  input,
  result,
}: {
  input: CompareInput;
  result?: CompareResult;
}) {
  const [visualMode, setVisualMode] = useState<VisualMode>('realistic');
  const [compareManual, setCompareManual] = useState(false);
  const [preset, setPreset] = useState<CameraPreset>('iso');
  const [presetVersion, setPresetVersion] = useState(0);

  const blockId = result?.slot_recommendation.block_id ?? 'I';
  const blockInfo = BLOCK_GATE_INFO[blockId] ?? BLOCK_GATE_INFO.I;
  const cluster: Cluster = result?.kproto?.zone ?? result?.regression.triage_label ?? blockInfo.zoneHint;

  const rawBay = result?.slot_recommendation.bay ?? 1;
  const rawRow = result?.slot_recommendation.row ?? 1;
  const rawTier = result?.slot_recommendation.tier ?? (cluster === 'FAST' ? 3 : cluster === 'MEDIUM' ? 2 : 1);

  // Tempatkan hero di baris terdepan (Row 3 = sisi kamera) dan bay 1..3 agar 100% tidak terhalang!
  const stageBay = ((Math.max(1, rawBay) - 1) % 3) + 1;
  const stageRow = STAGE_ROWS; // Row 3 (sisi pandang utama)
  const stageTier = compareManual ? 1 : Math.min(4, Math.max(1, rawTier));

  const targetWorld = useMemo(
    () => slotToWorld(stageBay, stageRow, stageTier, input.size, STAGE_BAYS, STAGE_ROWS),
    [stageBay, stageRow, stageTier, input.size],
  );

  const contextContainers = useMemo(
    () => buildStageContext(stageBay, stageRow, stageTier, cluster, compareManual),
    [stageBay, stageRow, stageTier, cluster, compareManual],
  );

  const dropSeed = useMemo(
    () => (result?.timestamp ? result.timestamp.length + rawBay * 7 + rawTier * 13 : 0),
    [result?.timestamp, rawBay, rawTier],
  );

  // Kamera isometrik yang membingkai seluruh 4 bay + spreader dengan seimbang
  const defaultPos = useMemo<[number, number, number]>(() => [26, 22, 38], []);
  const defaultTarget = useMemo<[number, number, number]>(() => [-1, 3.0, 0], []);
  const spec = containerSpec(input.size);

  const triggerPreset = (next: CameraPreset) => {
    setPreset(next);
    setPresetVersion((v) => v + 1);
  };

  const calloutTopY = (compareManual ? 3.2 : stageTier + 0.35) * ISO_668.TIER_PITCH + 2.6;
  const calloutTitle = compareManual
    ? 'RISIKO MANUAL · 2x RE-HANDLING'
    : `Blok ${blockId} · B${rawBay} R${rawRow} T${rawTier}`;
  const calloutSub = compareManual
    ? `${input.containerNumber} tertindih 2 kontainer C2`
    : `${CLUSTER_HEX[cluster].short} · ${
        result ? `${result.regression.lightgbm_quantile.q50_h.toFixed(1)} jam · 0 re-handling` : 'Pratinjau ISO 668'
      }`;

  return (
    <div className="overflow-hidden rounded-lg border border-border-default bg-bg-raised">
      {/* Toolbar kontrol 3D */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-bg-surface/80 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-text-primary">
            <Box className="h-3.5 w-3.5 text-accent-text" aria-hidden />
            Digital Twin 3D · Blok {blockId}
          </span>
          <span className="rounded border border-border-subtle bg-bg-raised px-1.5 py-0.5 font-mono text-[11px] text-text-secondary">
            ISO 668 · {input.size}ft ({spec.length.toFixed(2)}×{spec.width.toFixed(2)}×{spec.height.toFixed(2)} m)
          </span>
          <span className="hidden text-[11px] text-text-secondary sm:inline">{blockInfo.distanceLabel}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-md border border-border-default bg-bg-page p-0.5" role="group" aria-label="Mode warna 3D">
            <button
              type="button"
              onClick={() => setVisualMode('realistic')}
              className={`cursor-pointer rounded px-2 py-1 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                visualMode === 'realistic' ? 'bg-accent-solid text-text-on-accent' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              Realistik
            </button>
            <button
              type="button"
              onClick={() => setVisualMode('cluster')}
              className={`cursor-pointer rounded px-2 py-1 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                visualMode === 'cluster' ? 'bg-accent-solid text-text-on-accent' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              Klaster ML
            </button>
          </div>

          <div className="inline-flex rounded-md border border-border-default bg-bg-page p-0.5" role="group" aria-label="Simulasi penumpukan">
            <button
              type="button"
              onClick={() => setCompareManual(false)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                !compareManual ? 'bg-safe-subtle text-safe-text' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Layers className="h-3 w-3" aria-hidden />
              LIFO K-Proto
            </button>
            <button
              type="button"
              onClick={() => setCompareManual(true)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                compareManual ? 'bg-danger-subtle text-danger-text' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <ShieldAlert className="h-3 w-3" aria-hidden />
              Risiko Manual
            </button>
          </div>

          <div className="inline-flex rounded-md border border-border-default bg-bg-page p-0.5" role="group" aria-label="Sudut kamera 3D">
            {(
              [
                ['iso', 'Iso'],
                ['focus', 'Fokus'],
                ['tier', 'Tier'],
                ['top', 'Atas'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => triggerPreset(id)}
                className={`cursor-pointer rounded px-2 py-1 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  preset === id ? 'bg-bg-surface text-text-primary' : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              aria-label="Reset kamera 3D"
              title="Reset sudut kamera"
              onClick={() => triggerPreset('iso')}
              className="cursor-pointer rounded px-1.5 py-1 text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="h-3 w-3" aria-hidden />
            </button>
          </div>
        </div>
      </div>

      {/* Viewport WebGL 3D */}
      <div className="relative h-[380px] w-full sm:h-[420px]">
        <WebGLBoundary
          fallback={
            <div className="flex h-full items-center justify-center p-6 text-center text-xs text-text-secondary">
              WebGL tidak tersedia di peramban ini. Hasil prediksi numerik dan rekomendasi slot tetap ditampilkan di bawah.
            </div>
          }
        >
          <Canvas
            shadows
            dpr={[1, 2]}
            frameloop="demand"
            camera={{ position: defaultPos, fov: 30, near: 0.5, far: 400 }}
            gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.08 }}
            onCreated={({ gl, invalidate }) => {
              gl.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());
              requestAnimationFrame(() => invalidate());
            }}
          >
            <TerminalLighting shadowSpan={48} />
            <YardApronSlab bays={STAGE_BAYS} rows={STAGE_ROWS} blockId={blockId} />

            {contextContainers.map((c) => {
              const pos = slotToWorld(c.bay, c.row, c.tier, c.size, STAGE_BAYS, STAGE_ROWS);
              return (
                <ContainerMesh3D
                  key={c.id}
                  containerNumber={c.containerNumber}
                  size={c.size}
                  weightTon={c.weightTon}
                  shippingLine={c.shippingLine}
                  cluster={c.cluster}
                  kprotoCluster={c.kprotoCluster}
                  dwellHours={c.dwellHours}
                  mode={c.rehandlingBlocker ? 'cluster' : visualMode}
                  position={pos}
                  highlighted={Boolean(c.rehandlingBlocker)}
                  highlightColor={c.rehandlingBlocker ? '#f87171' : undefined}
                  opacity={c.rehandlingBlocker ? 0.9 : 0.96}
                />
              );
            })}

            <AnimatedHeroPlacement
              input={input}
              result={result}
              targetWorld={targetWorld}
              mode={visualMode}
              dropSeed={dropSeed}
              compareManual={compareManual}
            />

            <SlotCalloutSprite
              position={[targetWorld[0], calloutTopY, targetWorld[2]]}
              title={calloutTitle}
              subtitle={calloutSub}
              tone={compareManual ? 'danger' : cluster === 'FAST' ? 'safe' : 'accent'}
            />

            <CameraRig
              preset={preset}
              presetVersion={presetVersion}
              defaultPos={defaultPos}
              defaultTarget={defaultTarget}
              focusTarget={targetWorld}
              maxDist={110}
            />
          </Canvas>
        </WebGLBoundary>

        <div className="pointer-events-none absolute inset-x-3 bottom-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="rounded border border-border-subtle/80 bg-bg-page/85 px-2.5 py-1 text-text-secondary backdrop-blur-sm">
            {compareManual ? (
              <span className="text-danger-text">
                Tanpa K-Prototypes: kontainer {input.containerNumber} tertindih di Tier 1 → alat berat harus memindahkan 2 kontainer C2 di atasnya.
              </span>
            ) : (
              <span>
                <strong className="text-text-primary">{input.containerNumber}</strong> →{' '}
                {result
                  ? `Blok ${blockId} · B${rawBay} R${rawRow} T${rawTier} (${result.regression.lightgbm_quantile.q50_h.toFixed(1)} jam · 0 re-handling)`
                  : 'Ubah form atau klik Prediksi & Petakan untuk menurunkan kontainer ke slot optimal'}
              </span>
            )}
          </div>
          <div className="hidden rounded border border-border-subtle/80 bg-bg-page/85 px-2 py-1 text-text-secondary backdrop-blur-sm md:block">
            Seret untuk putar · Gulir untuk zoom · Klik kanan untuk geser
          </div>
        </div>
      </div>
    </div>
  );
}
