import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Edges } from '@react-three/drei';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Layers,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Tag,
} from 'lucide-react';
import type { BatchPlanComparison, ContainerPlanDiff, OverflowQueueEntry, SlotPlacement } from '../../lib/types';
import { fmt1 } from '../../lib/format';
import { Kbd, ThresholdMeter } from '../ui';
import { CLUSTER_HEX, containerSpec, ISO_668, resolveLivery, slotToWorld, type VisualMode } from './isoSpec';
import {
  createCalloutBadgeTexture,
  createComparisonApronTexture,
  createContainerRoofTexture,
  createContainerSideTexture,
  getBicTagSpriteTexture,
  getCorrugatedPbrMaps,
} from './textures';
import {
  CameraRig,
  GantrySpreader3D,
  TerminalLighting,
  WebGLBoundary,
  type CameraPreset,
} from './YardSceneShared';

export type CompareViewMode = 'before' | 'xgboost' | 'after';
export type CompareColorMode = 'company' | 'cluster' | 'risk' | 'algodiff';
type PlaybackTab = 'build' | 'pickup';

const DETAILED_THRESHOLD = 80;
const MAX_HERO_UNITS = 20;
const MAX_SPRITES = 5;

// Geometri bersama untuk seluruh unit 20ft & 40ft agar hemat draw-call & memori GPU
const SHARED_BOX_20 = new THREE.BoxGeometry(
  ISO_668.FT20.length - 0.06,
  ISO_668.FT20.height - 0.04,
  ISO_668.FT20.width - 0.06,
);
const SHARED_BOX_40 = new THREE.BoxGeometry(
  ISO_668.FT40.length - 0.06,
  ISO_668.FT40.height - 0.04,
  ISO_668.FT40.width - 0.06,
);
const SHARED_OUTLINE_20 = new THREE.BoxGeometry(
  ISO_668.FT20.length + 0.02,
  ISO_668.FT20.height + 0.04,
  ISO_668.FT20.width + 0.02,
);
const SHARED_OUTLINE_40 = new THREE.BoxGeometry(
  ISO_668.FT40.length + 0.02,
  ISO_668.FT40.height + 0.04,
  ISO_668.FT40.width + 0.02,
);

function slotForMode(c: ContainerPlanDiff, mode: CompareViewMode): SlotPlacement | null {
  if (c.queued) return null;
  if (mode === 'before') return c.manualSlot;
  if (mode === 'xgboost') return c.xgbSlot;
  return c.dockSenseSlot;
}

interface SimHudState {
  phase: 'idle' | 'playing' | 'done';
  progressPct: number;
  movesDone: number;
  extraMinutes: number;
  narration: string;
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function deterministicJitter(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) | 0;
  return ((Math.abs(h) % 100) / 100 - 0.5) * 0.06;
}

function overflowPadSlotWorld(idx: number, padX: number): [number, number, number] {
  const cols = 2;
  const rowsLocal = 6;
  const col = idx % cols;
  const row = Math.floor(idx / cols) % rowsLocal;
  const tier = Math.floor(idx / (cols * rowsLocal));
  const x = padX - 6.5 + col * 13.0;
  const z = -((rowsLocal - 1) * 3.1) / 2 + row * 3.1;
  const y = ISO_668.FT40.height / 2 + tier * ISO_668.FT40.height;
  return [x, y, z];
}

function ComparisonApronSlab({
  bays,
  rows,
  fastBayEnd,
  mediumBayEnd,
}: {
  bays: number;
  rows: number;
  fastBayEnd: number;
  mediumBayEnd: number;
}) {
  const slabW = bays * ISO_668.BAY_PITCH + 14;
  const slabD = rows * ISO_668.ROW_PITCH + 10;
  const apronTex = useMemo(
    () => createComparisonApronTexture(bays, rows, fastBayEnd, mediumBayEnd),
    [bays, rows, fastBayEnd, mediumBayEnd],
  );
  useEffect(() => () => apronTex.dispose(), [apronTex]);
  const gateX = -slabW / 2 + 1.4;

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[slabW, slabD]} />
        <meshStandardMaterial map={apronTex} roughness={0.86} metalness={0.06} />
      </mesh>
      <mesh position={[0, -0.38, 0]} receiveShadow>
        <boxGeometry args={[slabW + 0.4, 0.7, slabD + 0.4]} />
        <meshStandardMaterial color="#111620" roughness={0.95} metalness={0.05} />
      </mesh>
      {/* Portal Gate #1 di sisi kiri (-X) */}
      <group position={[gateX, 0, 0]}>
        {[-slabD * 0.34, slabD * 0.34].map((bz, idx) => (
          <group key={idx} position={[0, 0, bz]}>
            <mesh position={[0, 1.45, 0]} castShadow>
              <cylinderGeometry args={[0.14, 0.16, 2.9, 12]} />
              <meshStandardMaterial color="#eab308" metalness={0.45} roughness={0.4} />
            </mesh>
            <mesh position={[0, 2.95, 0]}>
              <sphereGeometry args={[0.14, 12, 12]} />
              <meshStandardMaterial color="#34d399" emissive="#10b981" emissiveIntensity={1.6} />
            </mesh>
          </group>
        ))}
        <mesh position={[0.45, 0.04, 0]}>
          <boxGeometry args={[0.22, 0.08, slabD * 0.74]} />
          <meshStandardMaterial color="#10b981" roughness={0.5} metalness={0.2} />
        </mesh>
      </group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.71, 0]}>
        <planeGeometry args={[Math.max(slabW * 4, 500), Math.max(slabD * 4, 300)]} />
        <meshStandardMaterial color="#0f141e" roughness={0.96} metalness={0.02} />
      </mesh>
    </group>
  );
}

/**
 * Zona Antrean Overflow 3D di luar Gate #1 (-X).
 * Mendukung animasi bertahap saat mode Susun Dari Kosong (kontainer antrean muncul tepat ketika kapasitas penuh).
 */
function OverflowStagingPad3D({
  queue,
  slabW,
  slabD,
  visibleStepRef,
  visibleQueuedCount,
  onSelectQueued,
}: {
  queue: OverflowQueueEntry[];
  slabW: number;
  slabD: number;
  visibleStepRef: React.MutableRefObject<number>;
  visibleQueuedCount: number;
  onSelectQueued: (id: string) => void;
}) {
  const { invalidate } = useThree();
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const pbr = useMemo(() => getCorrugatedPbrMaps(), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const visible = useMemo(() => queue.slice(0, 36), [queue]);

  const padW = 28;
  const padD = Math.max(18, Math.min(slabD, 28));
  const padX = -slabW / 2 - padW / 2 - 4.5;

  const materials = useMemo(() => {
    const sideMat = new THREE.MeshStandardMaterial({
      color: '#dc2626',
      map: pbr.instancedSideAlbedo,
      normalMap: pbr.sideNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: pbr.sideRoughness,
      roughness: 0.55,
      metalness: 0.35,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: '#b91c1c',
      map: pbr.instancedRoofAlbedo,
      normalMap: pbr.roofNormal,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughnessMap: pbr.roofRoughness,
      roughness: 0.58,
      metalness: 0.32,
    });
    return [sideMat, sideMat, roofMat, roofMat, sideMat, sideMat];
  }, [pbr]);

  useEffect(() => {
    return () => {
      const seen = new Set<THREE.Material>();
      for (const m of materials) {
        if (!seen.has(m)) {
          m.dispose();
          seen.add(m);
        }
      }
    };
  }, [materials]);

  const syncPadMatrices = () => {
    const mesh = meshRef.current;
    if (!mesh || visible.length === 0) return;
    const step = visibleStepRef.current;
    for (let i = 0; i < visible.length; i++) {
      const q = visible[i];
      const [x, y, z] = overflowPadSlotWorld(i, padX);
      const scaleX = q.size >= 40 ? 0.96 : 0.52;
      if (q.fifoSequence > Math.ceil(step)) {
        dummy.position.set(x, -20, z);
        dummy.scale.setScalar(0.0001);
      } else {
        const dropFrac = Math.min(1, Math.max(0, step - (q.fifoSequence - 1)));
        const easedDrop = easeInOutCubic(dropFrac);
        const curY = y + (1 - easedDrop) * 7.5;
        dummy.position.set(x, curY, z);
        dummy.scale.set(scaleX, 0.96, 0.96);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };

  useEffect(() => {
    syncPadMatrices();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, padX, visibleQueuedCount]);

  useFrame(() => {
    syncPadMatrices();
  });

  const shownCount = Math.min(queue.length, visibleQueuedCount);
  const shownTeu = useMemo(
    () => queue.slice(0, shownCount).reduce((s, q) => s + q.teu, 0),
    [queue, shownCount],
  );
  const tagTex = useMemo(
    () =>
      queue.length > 0
        ? createCalloutBadgeTexture(
            shownCount > 0 ? `ANTREAN OVERFLOW (${shownCount}/${queue.length})` : 'ZONA ANTREAN OVERFLOW (SIAGA)',
            shownCount > 0 ? `${shownTeu} TEU MENUNGGU SLOT` : 'Terisi otomatis jika kapasitas penuh',
            shownCount > 0 ? 'danger' : 'neutral',
          )
        : null,
    [queue.length, shownCount, shownTeu],
  );
  const prevTagRef = useRef<THREE.CanvasTexture | null>(null);
  useEffect(() => {
    if (prevTagRef.current && prevTagRef.current !== tagTex) prevTagRef.current.dispose();
    prevTagRef.current = tagTex;
    if (tagTex) tagTex.needsUpdate = true;
  }, [tagTex]);

  if (queue.length === 0) return null;

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[padX, 0.02, 0]} receiveShadow>
        <planeGeometry args={[padW, padD]} />
        <meshStandardMaterial color={shownCount > 0 ? '#3a1216' : '#1b2230'} roughness={0.9} metalness={0.05} />
      </mesh>
      <mesh position={[padX, 0.06, -padD / 2]}>
        <boxGeometry args={[padW, 0.12, 0.35]} />
        <meshStandardMaterial color="#ef4444" emissive="#dc2626" emissiveIntensity={shownCount > 0 ? 0.7 : 0.15} />
      </mesh>
      <mesh position={[padX, 0.06, padD / 2]}>
        <boxGeometry args={[padW, 0.12, 0.35]} />
        <meshStandardMaterial color="#ef4444" emissive="#dc2626" emissiveIntensity={shownCount > 0 ? 0.7 : 0.15} />
      </mesh>

      <instancedMesh
        ref={meshRef}
        args={[SHARED_BOX_40, materials, visible.length]}
        receiveShadow
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (e.instanceId != null && visible[e.instanceId]) {
            onSelectQueued(visible[e.instanceId].id);
          }
        }}
      />

      {tagTex && (
        <sprite position={[padX, 13.0, 0]} scale={[15.5, 3.0, 1]} renderOrder={1000}>
          <spriteMaterial map={tagTex} transparent depthTest={false} depthWrite={false} />
        </sprite>
      )}
    </group>
  );
}

/**
 * Hero-LOD Container Unit dengan stensil BIC unik pada dinding samping & atap.
 */
function BatchContainerUnit({
  item,
  viewMode,
  colorMode,
  isBlockedNow,
  isSelected,
  isBlockerOfSelected,
  isCompanyMatch,
  dimmed,
  showLabel,
  labelTone,
  labelSub,
  initialPos,
  registerRef,
  onSelect,
  onHover,
}: {
  item: ContainerPlanDiff;
  viewMode: CompareViewMode;
  colorMode: CompareColorMode;
  isBlockedNow: boolean;
  isSelected: boolean;
  isBlockerOfSelected: boolean;
  isCompanyMatch: boolean;
  dimmed: boolean;
  showLabel: boolean;
  labelTone: 'neutral' | 'accent' | 'company' | 'danger' | 'safe';
  labelSub: string;
  initialPos: [number, number, number];
  registerRef: (id: string, node: THREE.Group | null) => void;
  onSelect: (c: ContainerPlanDiff) => void;
  onHover: (c: ContainerPlanDiff | null) => void;
}) {
  const spec = containerSpec(item.size);
  const H = spec.height - 0.04;
  const pbr = useMemo(() => getCorrugatedPbrMaps(), []);

  const visualMode: VisualMode = colorMode === 'cluster' ? 'cluster' : 'realistic';
  const isDivergent = item.zoneDisagreement || Math.abs(item.lgbMinusXgbHours ?? 0) >= 10;
  const isXgbView = viewMode === 'xgboost';
  const activeCluster = isXgbView ? item.xgbCluster : item.cluster;
  const activeDwell = isXgbView ? (item.xgbPredictedDwellHours ?? item.predictedDwellHours) : item.predictedDwellHours;
  const activeKproto = isXgbView ? null : item.kprotoCluster;

  const overrideBodyColor =
    colorMode === 'risk'
      ? isBlockedNow
        ? '#b93131'
        : '#247a5b'
      : colorMode === 'algodiff'
        ? isDivergent
          ? '#c77c18'
          : '#2d556b'
        : item.initialState === 'IN_YARD' && colorMode === 'company'
          ? '#4b5563'
          : null;

  const sideTex = useMemo(
    () =>
      createContainerSideTexture({
        containerNumber: item.containerNumber,
        size: item.size,
        weightTon: item.weightTon,
        shippingLine: item.shippingLine,
        doctype: item.jobDelDoctype,
        cluster: activeCluster,
        kprotoCluster: activeKproto,
        dwellHours: activeDwell,
        mode: visualMode,
        overrideBodyColor,
      }),
    [
      item.containerNumber,
      item.size,
      item.weightTon,
      item.shippingLine,
      item.jobDelDoctype,
      activeCluster,
      activeKproto,
      activeDwell,
      visualMode,
      overrideBodyColor,
    ],
  );

  const roofTex = useMemo(
    () =>
      createContainerRoofTexture({
        containerNumber: item.containerNumber,
        size: item.size,
        weightTon: item.weightTon,
        shippingLine: item.shippingLine,
        doctype: item.jobDelDoctype,
        cluster: activeCluster,
        kprotoCluster: activeKproto,
        dwellHours: activeDwell,
        mode: visualMode,
        overrideBodyColor,
      }),
    [
      item.containerNumber,
      item.size,
      item.weightTon,
      item.shippingLine,
      item.jobDelDoctype,
      activeCluster,
      activeKproto,
      activeDwell,
      visualMode,
      overrideBodyColor,
    ],
  );

  useEffect(() => {
    return () => {
      sideTex.dispose();
      roofTex.dispose();
    };
  }, [sideTex, roofTex]);

  const livery = resolveLivery(item.containerNumber, item.shippingLine);
  const bodyHex = overrideBodyColor ?? (colorMode === 'cluster' ? CLUSTER_HEX[activeCluster].body : livery.body);
  const opacity = dimmed ? 0.24 : 1;
  const transparent = dimmed;

  const materials = useMemo(() => {
    const common = {
      metalness: colorMode === 'cluster' ? 0.24 : 0.38,
      roughness: 0.54,
      transparent,
      opacity,
    };
    const endMat = new THREE.MeshStandardMaterial({ ...common, color: bodyHex, roughnessMap: pbr.roofRoughness });
    const roofMat = new THREE.MeshStandardMaterial({
      ...common,
      map: roofTex,
      normalMap: pbr.roofNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughnessMap: pbr.roofRoughness,
    });
    const bottomMat = new THREE.MeshStandardMaterial({ color: '#151b26', roughness: 0.85, transparent, opacity });
    const sideMat = new THREE.MeshStandardMaterial({
      ...common,
      map: sideTex,
      normalMap: pbr.sideNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: pbr.sideRoughness,
    });
    return [endMat, endMat, roofMat, bottomMat, sideMat, sideMat];
  }, [bodyHex, colorMode, pbr, roofTex, sideTex, transparent, opacity]);

  useEffect(() => {
    return () => {
      const seen = new Set<THREE.Material>();
      for (const m of materials) {
        if (!seen.has(m)) {
          m.dispose();
          seen.add(m);
        }
      }
    };
  }, [materials]);

  const labelTex = useMemo(
    () => (showLabel ? getBicTagSpriteTexture(item.containerNumber, labelSub, labelTone) : null),
    [showLabel, item.containerNumber, labelSub, labelTone],
  );

  const showOutline =
    isSelected ||
    isBlockerOfSelected ||
    isCompanyMatch ||
    (isBlockedNow && colorMode === 'risk') ||
    (isDivergent && colorMode === 'algodiff');
  const outlineColor = isSelected
    ? '#ffffff'
    : isBlockerOfSelected
      ? '#f87171'
      : isCompanyMatch
        ? '#c084fc'
        : colorMode === 'algodiff' && isDivergent
          ? '#fbbf24'
          : '#f87171';

  const boxGeom = item.size >= 40 ? SHARED_BOX_40 : SHARED_BOX_20;
  const outlineGeom = item.size >= 40 ? SHARED_OUTLINE_40 : SHARED_OUTLINE_20;

  return (
    <group
      ref={(node) => registerRef(item.id, node)}
      position={initialPos}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(item);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover(item);
      }}
      onPointerOut={() => onHover(null)}
    >
      <mesh castShadow receiveShadow geometry={boxGeom} material={materials} />
      {showOutline && (
        <mesh geometry={outlineGeom}>
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          <Edges scale={1} threshold={15} color={outlineColor} lineWidth={isSelected ? 2.4 : 1.7} />
        </mesh>
      )}
      {labelTex && (
        <sprite position={[0, H / 2 + 1.85, 0]} scale={[6.4, 1.46, 1]} renderOrder={999}>
          <spriteMaterial map={labelTex} transparent depthTest={false} depthWrite={false} />
        </sprite>
      )}
    </group>
  );
}

/**
 * Layer InstancedMesh berperforma tinggi (mendukung morph 3-arah & penyusunan 1-per-1 dari kosong pada 60 FPS).
 */
function InstancedBatchLayer({
  items,
  size,
  viewMode,
  colorMode,
  trackedCompany,
  worldMap,
  fromModeRef,
  toModeRef,
  morphProgressRef,
  visibleStepRef,
  buildSyncTick,
  onSelect,
  onHover,
}: {
  items: ContainerPlanDiff[];
  size: 20 | 40;
  viewMode: CompareViewMode;
  colorMode: CompareColorMode;
  trackedCompany: string | null;
  worldMap: Map<string, Record<CompareViewMode, [number, number, number]>>;
  fromModeRef: React.MutableRefObject<CompareViewMode>;
  toModeRef: React.MutableRefObject<CompareViewMode>;
  morphProgressRef: React.MutableRefObject<number>;
  visibleStepRef: React.MutableRefObject<number>;
  buildSyncTick: number;
  onSelect: (c: ContainerPlanDiff) => void;
  onHover: (c: ContainerPlanDiff | null) => void;
}) {
  const { invalidate } = useThree();
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const pbr = useMemo(() => getCorrugatedPbrMaps(), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const geom = size === 40 ? SHARED_BOX_40 : SHARED_BOX_20;

  const materials = useMemo(() => {
    const common = { color: '#ffffff', metalness: 0.34, roughness: 0.56 };
    const sideMat = new THREE.MeshStandardMaterial({
      ...common,
      map: pbr.instancedSideAlbedo,
      normalMap: pbr.sideNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: pbr.sideRoughness,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      ...common,
      map: pbr.instancedRoofAlbedo,
      normalMap: pbr.roofNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughnessMap: pbr.roofRoughness,
    });
    return [sideMat, sideMat, roofMat, roofMat, sideMat, sideMat];
  }, [pbr]);

  useEffect(() => {
    return () => {
      const seen = new Set<THREE.Material>();
      for (const m of materials) {
        if (!seen.has(m)) {
          m.dispose();
          seen.add(m);
        }
      }
    };
  }, [materials]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const color = new THREE.Color();
    const hasCompanyFilter = Boolean(trackedCompany);

    for (let i = 0; i < items.length; i++) {
      const c = items[i];
      const slot = slotForMode(c, viewMode);
      const isBlocked = (slot?.rehandlingMoves ?? 0) > 0;
      const isDivergent = c.zoneDisagreement || Math.abs(c.lgbMinusXgbHours ?? 0) >= 10;
      const activeCluster = viewMode === 'xgboost' ? c.xgbCluster : c.cluster;

      let hex: string;
      if (colorMode === 'risk') {
        hex = isBlocked ? '#b93131' : '#247a5b';
      } else if (colorMode === 'algodiff') {
        hex = isDivergent ? '#c77c18' : '#2d556b';
      } else if (colorMode === 'cluster') {
        hex = CLUSTER_HEX[activeCluster].body;
      } else if (c.initialState === 'IN_YARD') {
        hex = '#4b5563';
      } else {
        hex = resolveLivery(c.containerNumber, c.shippingLine).body;
      }

      color.set(hex);
      color.offsetHSL(0, 0, deterministicJitter(c.containerNumber));
      if (hasCompanyFilter && c.shippingLine !== trackedCompany) {
        color.multiplyScalar(0.35);
      }
      mesh.setColorAt(i, color);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    invalidate();
  }, [items, viewMode, colorMode, trackedCompany, invalidate]);

  const syncMatrices = () => {
    const mesh = meshRef.current;
    if (!mesh || items.length === 0) return;
    const eased = easeInOutCubic(morphProgressRef.current);
    const liftArc = Math.sin(eased * Math.PI);
    const fromM = fromModeRef.current;
    const toM = toModeRef.current;
    const step = visibleStepRef.current;

    for (let i = 0; i < items.length; i++) {
      const c = items[i];
      const w = worldMap.get(c.id);
      if (!w) continue;
      if (c.fifoSequence > Math.ceil(step)) {
        dummy.position.set(0, -30, 0);
        dummy.scale.setScalar(0.0001);
      } else {
        const pFrom = w[fromM];
        const pTo = w[toM];
        const moved = pFrom[0] !== pTo[0] || pFrom[1] !== pTo[1] || pFrom[2] !== pTo[2];
        const baseX = pFrom[0] + (pTo[0] - pFrom[0]) * eased;
        const baseY = pFrom[1] + (pTo[1] - pFrom[1]) * eased + (moved ? liftArc * 2.4 : 0);
        const baseZ = pFrom[2] + (pTo[2] - pFrom[2]) * eased;

        // Efek turun vertikal halus untuk kontainer yang baru mendarat saat simulasi dari kosong
        const dropFrac = Math.min(1, Math.max(0, step - (c.fifoSequence - 1)));
        const dropOffset = (1 - easeInOutCubic(dropFrac)) * 8.0;
        dummy.position.set(baseX, baseY + dropOffset, baseZ);
        dummy.scale.setScalar(1);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (morphProgressRef.current >= 1) mesh.computeBoundingSphere();
  };

  useEffect(() => {
    syncMatrices();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, worldMap, viewMode, buildSyncTick]);

  useFrame(() => {
    syncMatrices();
  });

  if (items.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geom, materials, items.length]}
      castShadow={items.length <= 450}
      receiveShadow
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        if (e.instanceId != null && items[e.instanceId]) {
          onSelect(items[e.instanceId]);
        }
      }}
      onPointerMove={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        if (e.instanceId != null && items[e.instanceId]) {
          onHover(items[e.instanceId]);
        }
      }}
      onPointerOut={() => onHover(null)}
    />
  );
}

interface CraneSegment {
  kind: 'blocker' | 'target';
  container: ContainerPlanDiff;
  startSec: number;
  durationSec: number;
  fromPos: [number, number, number];
  toPos: [number, number, number];
  moveIndex: number;
}

function BatchSceneContent({
  plan,
  visibleContainers,
  viewMode,
  colorMode,
  showBicLabels,
  selectedId,
  trackedCompany,
  playbackTab,
  buildPlaying,
  buildSpeed,
  buildStepProp,
  buildSyncTick,
  onBuildStepChange,
  onBuildComplete,
  simPlaying,
  simSpeed,
  simResetKey,
  scrubPct,
  scrubVersion,
  preset,
  presetVersion,
  defaultPos,
  defaultTarget,
  onSelect,
  onHover,
  onHudUpdate,
  onSimComplete,
}: {
  plan: BatchPlanComparison;
  visibleContainers: ContainerPlanDiff[];
  viewMode: CompareViewMode;
  colorMode: CompareColorMode;
  showBicLabels: boolean;
  selectedId: string | null;
  trackedCompany: string | null;
  playbackTab: PlaybackTab;
  buildPlaying: boolean;
  buildSpeed: number;
  buildStepProp: number;
  buildSyncTick: number;
  onBuildStepChange: (stepInt: number) => void;
  onBuildComplete: () => void;
  simPlaying: boolean;
  simSpeed: number;
  simResetKey: number;
  scrubPct: number | null;
  scrubVersion: number;
  preset: CameraPreset;
  presetVersion: number;
  defaultPos: [number, number, number];
  defaultTarget: [number, number, number];
  onSelect: (c: ContainerPlanDiff) => void;
  onHover: (c: ContainerPlanDiff | null) => void;
  onHudUpdate: (hud: SimHudState) => void;
  onSimComplete: () => void;
}) {
  const { invalidate } = useThree();
  const groupRefs = useRef(new Map<string, THREE.Group>());
  const spreaderRef = useRef<THREE.Group>(null);
  const fromModeRef = useRef<CompareViewMode>(viewMode);
  const toModeRef = useRef<CompareViewMode>(viewMode);
  const morphProgressRef = useRef(1);
  const visibleStepRef = useRef(buildStepProp);
  const lastReportedStepRef = useRef(Math.floor(buildStepProp));
  const simTimeRef = useRef(0);
  const simActiveRef = useRef(false);
  const lastHudStampRef = useRef('');

  const { bays, rows, fastBayEnd, mediumBayEnd } = plan.grid;
  const slabW = bays * ISO_668.BAY_PITCH + 14;
  const slabD = rows * ISO_668.ROW_PITCH + 10;
  const maxSpan = Math.max(slabW, slabD);
  const padX = -slabW / 2 - 28 / 2 - 4.5;
  const totalN = plan.containers.length;

  useEffect(() => {
    visibleStepRef.current = playbackTab === 'pickup' ? totalN : buildStepProp;
    lastReportedStepRef.current = Math.floor(visibleStepRef.current);
    invalidate();
  }, [buildStepProp, buildSyncTick, playbackTab, totalN, invalidate]);

  const placedVisible = useMemo(
    () => visibleContainers.filter((c) => !c.queued && c.manualSlot && c.xgbSlot && c.dockSenseSlot),
    [visibleContainers],
  );

  const worldMap = useMemo(() => {
    const m = new Map<string, Record<CompareViewMode, [number, number, number]>>();
    for (const c of placedVisible) {
      m.set(c.id, {
        before: slotToWorld(c.manualSlot!.bay, c.manualSlot!.row, c.manualSlot!.tier, c.size, bays, rows),
        xgboost: slotToWorld(c.xgbSlot!.bay, c.xgbSlot!.row, c.xgbSlot!.tier, c.size, bays, rows),
        after: slotToWorld(c.dockSenseSlot!.bay, c.dockSenseSlot!.row, c.dockSenseSlot!.tier, c.size, bays, rows),
      });
    }
    return m;
  }, [placedVisible, bays, rows]);

  useEffect(() => {
    if (toModeRef.current !== viewMode) {
      fromModeRef.current = toModeRef.current;
      toModeRef.current = viewMode;
      morphProgressRef.current = 0;
      invalidate();
    }
  }, [viewMode, invalidate]);

  const byNumber = useMemo(() => new Map(placedVisible.map((c) => [c.containerNumber, c])), [placedVisible]);
  const byIdAll = useMemo(() => new Map(plan.containers.map((c) => [c.id, c])), [plan.containers]);
  const byFifoSeq = useMemo(() => new Map(plan.containers.map((c) => [c.fifoSequence, c])), [plan.containers]);

  const selectedContainer = useMemo(
    () => placedVisible.find((c) => c.id === selectedId) ?? null,
    [placedVisible, selectedId],
  );

  const activeBlockerNumbers = useMemo(() => {
    if (!selectedContainer) return new Set<string>();
    const slot = slotForMode(selectedContainer, viewMode);
    return new Set(slot?.blockingContainers ?? []);
  }, [selectedContainer, viewMode]);

  const useHybridInstancing = placedVisible.length > DETAILED_THRESHOLD;

  const { heroContainers, instanced20, instanced40 } = useMemo(() => {
    if (!useHybridInstancing) {
      return {
        heroContainers: placedVisible,
        instanced20: [] as ContainerPlanDiff[],
        instanced40: [] as ContainerPlanDiff[],
      };
    }
    const heroIds = new Set<string>();
    if (selectedContainer) heroIds.add(selectedContainer.id);
    for (const c of placedVisible) {
      if (activeBlockerNumbers.has(c.containerNumber)) heroIds.add(c.id);
    }
    if (trackedCompany) {
      for (const c of placedVisible) {
        if (heroIds.size >= MAX_HERO_UNITS) break;
        if (c.shippingLine === trackedCompany) heroIds.add(c.id);
      }
    }
    const heroes: ContainerPlanDiff[] = [];
    const i20: ContainerPlanDiff[] = [];
    const i40: ContainerPlanDiff[] = [];
    for (const c of placedVisible) {
      if (heroIds.has(c.id)) heroes.push(c);
      else if (c.size >= 40) i40.push(c);
      else i20.push(c);
    }
    return { heroContainers: heroes, instanced20: i20, instanced40: i40 };
  }, [useHybridInstancing, placedVisible, selectedContainer, activeBlockerNumbers, trackedCompany]);

  const { segments, totalSimSec } = useMemo(() => {
    if (!selectedContainer) return { segments: [] as CraneSegment[], totalSimSec: 0 };
    const activeSlot = slotForMode(selectedContainer, viewMode);
    if (!activeSlot) return { segments: [] as CraneSegment[], totalSimSec: 0 };
    const segs: CraneSegment[] = [];
    let cursor = 0;

    activeSlot.blockingContainers.forEach((bicNum, idx) => {
      const bItem = byNumber.get(bicNum);
      if (!bItem) return;
      const wPos = worldMap.get(bItem.id);
      if (!wPos) return;
      const fromPos = wPos[viewMode];
      const bufX = Math.max(-slabW / 2 + 9, Math.min(slabW / 2 - 9, fromPos[0] + (idx - 0.5) * 4.5));
      const bufZ = -slabD / 2 + 2.3;
      const bufY = containerSpec(bItem.size).height / 2;
      segs.push({
        kind: 'blocker',
        container: bItem,
        startSec: cursor,
        durationSec: 2.5,
        fromPos,
        toPos: [bufX, bufY, bufZ],
        moveIndex: idx + 1,
      });
      cursor += 2.5;
    });

    const tPos = worldMap.get(selectedContainer.id);
    if (tPos) {
      segs.push({
        kind: 'target',
        container: selectedContainer,
        startSec: cursor,
        durationSec: 2.2,
        fromPos: tPos[viewMode],
        toPos: [-slabW / 2 + 7.2, 2.2, slabD / 2 - 2.3],
        moveIndex: activeSlot.blockingContainers.length,
      });
      cursor += 2.2;
    }

    return { segments: segs, totalSimSec: cursor };
  }, [selectedContainer, viewMode, byNumber, worldMap, slabW, slabD]);

  useEffect(() => {
    simTimeRef.current = 0;
    simActiveRef.current = false;
    lastHudStampRef.current = '';
    if (spreaderRef.current) spreaderRef.current.visible = false;
    invalidate();
  }, [simResetKey, viewMode, selectedId, plan, playbackTab, invalidate]);

  useEffect(() => {
    if (playbackTab === 'pickup' && simPlaying && totalSimSec > 0) {
      if (simTimeRef.current >= totalSimSec) simTimeRef.current = 0;
      simActiveRef.current = true;
      morphProgressRef.current = 1;
    }
    invalidate();
  }, [playbackTab, simPlaying, totalSimSec, viewMode, invalidate]);

  useEffect(() => {
    if (playbackTab !== 'pickup' || scrubPct == null || totalSimSec <= 0) return;
    simActiveRef.current = true;
    morphProgressRef.current = 1;
    simTimeRef.current = (Math.max(0, Math.min(100, scrubPct)) / 100) * totalSimSec;
    lastHudStampRef.current = '';
    invalidate();
  }, [playbackTab, scrubPct, scrubVersion, totalSimSec, viewMode, invalidate]);

  useEffect(() => {
    invalidate();
  }, [viewMode, colorMode, showBicLabels, selectedId, trackedCompany, visibleContainers, buildPlaying, invalidate]);

  const registerRef = useMemo(
    () => (id: string, node: THREE.Group | null) => {
      if (node) groupRefs.current.set(id, node);
      else groupRefs.current.delete(id);
    },
    [],
  );

  const labelSet = useMemo(() => {
    const ids = new Set<string>();
    const usedStacks = new Set<string>();
    const addIfFree = (c: ContainerPlanDiff | null | undefined, force = false) => {
      if (!c) return;
      const s = slotForMode(c, viewMode);
      if (!s) return;
      const stackKey = `${s.bay}:${s.row}`;
      if (!force && usedStacks.has(stackKey)) return;
      usedStacks.add(stackKey);
      ids.add(c.id);
    };
    addIfFree(selectedContainer, true);
    for (const c of heroContainers) {
      if (ids.size >= MAX_SPRITES) break;
      if (activeBlockerNumbers.has(c.containerNumber)) addIfFree(c);
    }
    if (!useHybridInstancing && ids.size < MAX_SPRITES) {
      const byBay = new Map<number, { item: ContainerPlanDiff; tier: number; row: number }>();
      for (const c of heroContainers) {
        if (trackedCompany && c.shippingLine !== trackedCompany) continue;
        const s = slotForMode(c, viewMode);
        if (!s) continue;
        const cur = byBay.get(s.bay);
        if (!cur || s.tier > cur.tier || (s.tier === cur.tier && s.row < cur.row)) {
          byBay.set(s.bay, { item: c, tier: s.tier, row: s.row });
        }
      }
      const sortedBays = [...byBay.entries()].sort((a, b) => a[0] - b[0]);
      let lastBay = -99;
      for (const [bay, v] of sortedBays) {
        if (ids.size >= MAX_SPRITES) break;
        if (bay - lastBay < 2) continue;
        addIfFree(v.item);
        lastBay = bay;
      }
    }
    return ids;
  }, [heroContainers, selectedContainer, activeBlockerNumbers, trackedCompany, viewMode, useHybridInstancing]);

  const focusTarget = useMemo<[number, number, number] | undefined>(() => {
    const anySelected = selectedId ? byIdAll.get(selectedId) : null;
    if (anySelected?.queued) return [padX, 3, 0];
    if (!selectedContainer) return undefined;
    const w = worldMap.get(selectedContainer.id);
    return w ? w[viewMode] : undefined;
  }, [selectedId, byIdAll, selectedContainer, worldMap, viewMode, padX]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    let needsNextFrame = false;

    // 1. Kemajuan animasi Susun Dari Kosong (1-per-1)
    if (playbackTab === 'build') {
      if (buildPlaying && visibleStepRef.current < totalN) {
        visibleStepRef.current = Math.min(totalN, visibleStepRef.current + delta * buildSpeed);
        if (visibleStepRef.current < totalN) needsNextFrame = true;
        else onBuildComplete();

        const stepInt = Math.floor(visibleStepRef.current);
        if (stepInt !== lastReportedStepRef.current) {
          lastReportedStepRef.current = stepInt;
          onBuildStepChange(stepInt);
        }
      }
    }

    // 2. Morph 3-arah + Visibilitas & drop-in Hero units
    if (!simActiveRef.current) {
      if (morphProgressRef.current < 1) {
        morphProgressRef.current = Math.min(1, morphProgressRef.current + delta / 1.15);
        if (morphProgressRef.current < 1) needsNextFrame = true;
      }

      const eased = easeInOutCubic(morphProgressRef.current);
      const liftArc = Math.sin(eased * Math.PI);
      const fromM = fromModeRef.current;
      const toM = toModeRef.current;
      const step = playbackTab === 'build' ? visibleStepRef.current : totalN;

      for (const c of heroContainers) {
        const g = groupRefs.current.get(c.id);
        const w = worldMap.get(c.id);
        if (!g || !w) continue;
        if (c.fifoSequence > Math.ceil(step)) {
          g.visible = false;
          continue;
        }
        g.visible = true;
        const pFrom = w[fromM];
        const pTo = w[toM];
        const moved = pFrom[0] !== pTo[0] || pFrom[1] !== pTo[1] || pFrom[2] !== pTo[2];
        const dropFrac = Math.min(1, Math.max(0, step - (c.fifoSequence - 1)));
        const dropOffset = (1 - easeInOutCubic(dropFrac)) * 8.2;
        g.position.set(
          pFrom[0] + (pTo[0] - pFrom[0]) * eased,
          pFrom[1] + (pTo[1] - pFrom[1]) * eased + (moved ? liftArc * 2.8 : 0) + dropOffset,
          pFrom[2] + (pTo[2] - pFrom[2]) * eased,
        );
      }

      // Tampilkan spreader crane RTG menurunkan kontainer aktif saat mode Susun Dari Kosong sedang berjalan
      if (spreaderRef.current) {
        if (playbackTab === 'build' && buildPlaying && step > 0 && step < totalN) {
          const activeSeq = Math.min(totalN, Math.floor(step) + 1);
          const activeItem = byFifoSeq.get(activeSeq);
          const dropFrac = Math.min(1, Math.max(0, step - (activeSeq - 1)));
          const easedDrop = easeInOutCubic(dropFrac);
          if (activeItem) {
            if (activeItem.queued && activeItem.queuePosition != null) {
              const [qx, qy, qz] = overflowPadSlotWorld((activeItem.queuePosition - 1) % 36, padX);
              spreaderRef.current.visible = true;
              spreaderRef.current.position.set(qx, qy + (1 - easedDrop) * 7.5 + 1.4, qz);
            } else {
              const w = worldMap.get(activeItem.id);
              if (w) {
                const pos = w[viewMode];
                spreaderRef.current.visible = true;
                spreaderRef.current.position.set(pos[0], pos[1] + (1 - easedDrop) * 8.2 + 1.4, pos[2]);
              } else {
                spreaderRef.current.visible = false;
              }
            }
          } else {
            spreaderRef.current.visible = false;
          }
        } else {
          spreaderRef.current.visible = false;
        }
      }
    }

    // 3. Animasi RTG Gantry Spreader saat simulasi pengambilan kontainer (Tab B)
    if (playbackTab === 'pickup' && simActiveRef.current && segments.length > 0) {
      if (simPlaying) {
        simTimeRef.current = Math.min(totalSimSec, simTimeRef.current + delta * simSpeed);
        if (simTimeRef.current < totalSimSec) needsNextFrame = true;
      }
      const t = simTimeRef.current;
      const Y_CRANE = 10.6;

      for (const c of heroContainers) {
        const g = groupRefs.current.get(c.id);
        const w = worldMap.get(c.id);
        if (!g || !w) continue;
        g.visible = true;
        const base = w[viewMode];
        g.position.set(base[0], base[1], base[2]);
      }

      let spreaderPos: [number, number, number] = [0, Y_CRANE, 0];
      let movesDone = 0;
      let narration = '';

      for (const seg of segments) {
        const g = groupRefs.current.get(seg.container.id);
        const endSec = seg.startSec + seg.durationSec;
        if (t >= endSec) {
          if (g) g.position.set(seg.toPos[0], seg.toPos[1], seg.toPos[2]);
          if (seg.kind === 'blocker') movesDone = seg.moveIndex;
          spreaderPos = [seg.toPos[0], seg.toPos[1] + 0.2, seg.toPos[2]];
        } else if (t >= seg.startSec) {
          const u = (t - seg.startSec) / seg.durationSec;
          if (u < 0.28) {
            const k = easeInOutCubic(u / 0.28);
            spreaderPos = [seg.fromPos[0], Y_CRANE + (seg.fromPos[1] - Y_CRANE) * k, seg.fromPos[2]];
            narration =
              seg.kind === 'blocker'
                ? `Re-handling #${seg.moveIndex}: RTG menjepit penghalang ${seg.container.containerNumber}`
                : `RTG menjepit target ${seg.container.containerNumber} (${seg.container.shippingLine})`;
          } else if (u < 0.54) {
            const k = easeInOutCubic((u - 0.28) / 0.26);
            const curY = seg.fromPos[1] + (Y_CRANE - 1.2 - seg.fromPos[1]) * k;
            if (g) g.position.set(seg.fromPos[0], curY, seg.fromPos[2]);
            spreaderPos = [seg.fromPos[0], curY, seg.fromPos[2]];
            narration =
              seg.kind === 'blocker'
                ? `Re-handling #${seg.moveIndex}: Mengangkat ${seg.container.containerNumber} keluar tumpukan…`
                : `Mengangkat kontainer target ${seg.container.containerNumber} dari slot…`;
          } else if (u < 0.82) {
            const k = easeInOutCubic((u - 0.54) / 0.28);
            const curX = seg.fromPos[0] + (seg.toPos[0] - seg.fromPos[0]) * k;
            const curZ = seg.fromPos[2] + (seg.toPos[2] - seg.fromPos[2]) * k;
            if (g) g.position.set(curX, Y_CRANE - 1.2, curZ);
            spreaderPos = [curX, Y_CRANE - 1.2, curZ];
            narration =
              seg.kind === 'blocker'
                ? `Re-handling #${seg.moveIndex}: Memindahkan ${seg.container.containerNumber} ke penyangga (+2,5 mnt)`
                : `Mengantar ${seg.container.containerNumber} menuju jalur truk Gate #1…`;
          } else {
            const k = easeInOutCubic((u - 0.82) / 0.18);
            const curY = Y_CRANE - 1.2 + (seg.toPos[1] - (Y_CRANE - 1.2)) * k;
            if (g) g.position.set(seg.toPos[0], curY, seg.toPos[2]);
            spreaderPos = [seg.toPos[0], curY, seg.toPos[2]];
            if (seg.kind === 'blocker') {
              movesDone = seg.moveIndex;
              narration = `Re-handling #${seg.moveIndex} selesai (${seg.container.containerNumber})`;
            } else {
              narration = `Kontainer ${seg.container.containerNumber} tiba di jalur truk Gate #1`;
            }
          }
          break;
        }
      }

      if (spreaderRef.current) {
        spreaderRef.current.visible = true;
        spreaderRef.current.position.set(spreaderPos[0], spreaderPos[1], spreaderPos[2]);
      }

      const progressPct = totalSimSec > 0 ? Math.min(100, Math.round((t / totalSimSec) * 100)) : 100;
      const done = t >= totalSimSec - 0.001;
      const finalNarration = done
        ? movesDone === 0
          ? `Selesai! ${selectedContainer?.containerNumber} diambil langsung (0 re-handling).`
          : `Selesai! Butuh ${movesDone}× re-handling (+${fmt1(movesDone * 2.5)} menit) sebelum ${selectedContainer?.containerNumber} terambil.`
        : narration;

      const stamp = `${done ? 'D' : 'P'}-${Math.floor(progressPct / 4)}-${movesDone}-${finalNarration.slice(0, 26)}`;
      if (stamp !== lastHudStampRef.current) {
        lastHudStampRef.current = stamp;
        onHudUpdate({
          phase: done ? 'done' : 'playing',
          progressPct,
          movesDone,
          extraMinutes: Number((movesDone * 2.5).toFixed(1)),
          narration: finalNarration,
        });
      }
      if (done && simPlaying) onSimComplete();
    }

    if (needsNextFrame) invalidate();
  });

  const hasCompanyFilter = Boolean(trackedCompany);
  const visibleQueuedCount = useMemo(() => {
    const lim = playbackTab === 'pickup' ? totalN : Math.ceil(buildStepProp);
    return plan.overflowQueue.filter((q) => q.fifoSequence <= lim).length;
  }, [plan.overflowQueue, playbackTab, buildStepProp, totalN]);

  return (
    <>
      <TerminalLighting shadowSpan={Math.max(46, Math.min(240, maxSpan * 0.72))} />
      <ComparisonApronSlab bays={bays} rows={rows} fastBayEnd={fastBayEnd} mediumBayEnd={mediumBayEnd} />

      <OverflowStagingPad3D
        queue={plan.overflowQueue}
        slabW={slabW}
        slabD={slabD}
        visibleStepRef={visibleStepRef}
        visibleQueuedCount={visibleQueuedCount}
        onSelectQueued={(id) => {
          const hit = byIdAll.get(id);
          if (hit) onSelect(hit);
        }}
      />

      {useHybridInstancing && (
        <>
          <InstancedBatchLayer
            items={instanced20}
            size={20}
            viewMode={viewMode}
            colorMode={colorMode}
            trackedCompany={trackedCompany}
            worldMap={worldMap}
            fromModeRef={fromModeRef}
            toModeRef={toModeRef}
            morphProgressRef={morphProgressRef}
            visibleStepRef={visibleStepRef}
            buildSyncTick={buildSyncTick}
            onSelect={onSelect}
            onHover={onHover}
          />
          <InstancedBatchLayer
            items={instanced40}
            size={40}
            viewMode={viewMode}
            colorMode={colorMode}
            trackedCompany={trackedCompany}
            worldMap={worldMap}
            fromModeRef={fromModeRef}
            toModeRef={toModeRef}
            morphProgressRef={morphProgressRef}
            visibleStepRef={visibleStepRef}
            buildSyncTick={buildSyncTick}
            onSelect={onSelect}
            onHover={onHover}
          />
        </>
      )}

      {heroContainers.map((c) => {
        const w = worldMap.get(c.id);
        const activeSlot = slotForMode(c, viewMode);
        if (!w || !activeSlot) return null;
        const isSelected = c.id === selectedId;
        const isBlocker = activeBlockerNumbers.has(c.containerNumber);
        const isCompanyMatch = trackedCompany != null && c.shippingLine === trackedCompany;
        const dimmed = hasCompanyFilter ? !isCompanyMatch && !isSelected : false;
        const activeDwell = viewMode === 'xgboost' ? (c.xgbPredictedDwellHours ?? c.predictedDwellHours) : c.predictedDwellHours;

        const labelTone: 'neutral' | 'accent' | 'company' | 'danger' | 'safe' = isSelected
          ? activeSlot.rehandlingMoves > 0
            ? 'danger'
            : 'safe'
          : isBlocker
            ? 'danger'
            : isCompanyMatch
              ? 'company'
              : activeSlot.rehandlingMoves > 0 && colorMode === 'risk'
                ? 'danger'
                : 'neutral';

        const labelSub =
          colorMode === 'algodiff' && c.xgbPredictedDwellHours != null
            ? `LGB ${fmt1(c.predictedDwellHours)}j vs XGB ${fmt1(c.xgbPredictedDwellHours)}j`
            : isSelected
              ? `${c.shippingLine} · ${activeSlot.rehandlingMoves > 0 ? `TERBLOKIR ${activeSlot.rehandlingMoves}×` : 'LANGSUNG AMBIL'} · ${fmt1(activeDwell)}j`
              : isBlocker
                ? `PENGHALANG · ${c.shippingLine} · ${fmt1(activeDwell)}j`
                : `${c.size}ft · B${activeSlot.bay}R${activeSlot.row}T${activeSlot.tier} · ${fmt1(activeDwell)}j`;

        return (
          <BatchContainerUnit
            key={c.id}
            item={c}
            viewMode={viewMode}
            colorMode={colorMode}
            isBlockedNow={activeSlot.rehandlingMoves > 0}
            isSelected={isSelected}
            isBlockerOfSelected={isBlocker}
            isCompanyMatch={isCompanyMatch}
            dimmed={dimmed}
            showLabel={showBicLabels && labelSet.has(c.id)}
            labelTone={labelTone}
            labelSub={labelSub}
            initialPos={w[viewMode]}
            registerRef={registerRef}
            onSelect={onSelect}
            onHover={onHover}
          />
        );
      })}

      <group ref={spreaderRef} visible={false}>
        <GantrySpreader3D position={[0, 0, 0]} size={selectedContainer?.size ?? 40} active />
      </group>

      <CameraRig
        preset={preset}
        presetVersion={presetVersion}
        defaultPos={defaultPos}
        defaultTarget={defaultTarget}
        focusTarget={focusTarget}
        maxDist={Math.max(180, maxSpan * 2.8)}
      />
    </>
  );
}

export function BatchCompareYard3D({
  plan,
  viewMode,
  onViewModeChange,
  colorMode: controlledColorMode,
  onColorModeChange,
  selectedId,
  onSelect,
  trackedCompany,
  focusTrigger = 0,
  initialBuildEmpty = false,
}: {
  plan: BatchPlanComparison;
  viewMode: CompareViewMode;
  onViewModeChange: (m: CompareViewMode) => void;
  colorMode?: CompareColorMode;
  onColorModeChange?: (c: CompareColorMode) => void;
  selectedId: string | null;
  onSelect: (c: ContainerPlanDiff) => void;
  trackedCompany: string | null;
  focusTrigger?: number;
  initialBuildEmpty?: boolean;
}) {
  const [localColorMode, setLocalColorMode] = useState<CompareColorMode>('company');
  const colorMode = controlledColorMode ?? localColorMode;
  const setColorMode = (next: CompareColorMode) => {
    if (onColorModeChange) onColorModeChange(next);
    else setLocalColorMode(next);
  };
  const [zoneFilter, setZoneFilter] = useState<'ALL' | 'I' | 'L' | 'P'>('ALL');
  const [showBicLabels, setShowBicLabels] = useState(true);
  const [preset, setPreset] = useState<CameraPreset>('iso');
  const [presetVersion, setPresetVersion] = useState(0);
  const [hovered, setHovered] = useState<ContainerPlanDiff | null>(null);

  // Mode pemutaran: 'build' (Susun 1-per-1 dari Yard Kosong) vs 'pickup' (Ambil Crane RTG)
  const [playbackTab, setPlaybackTab] = useState<PlaybackTab>('build');
  const totalN = plan.containers.length;
  const [buildStep, setBuildStep] = useState<number>(initialBuildEmpty ? 0 : totalN);
  const [buildPlaying, setBuildPlaying] = useState(false);
  const [buildSpeed, setBuildSpeed] = useState<number>(totalN > 200 ? 18 : 2);
  const [buildSyncTick, setBuildSyncTick] = useState(0);

  // State simulasi pengambilan RTG
  const [simPlaying, setSimPlaying] = useState(false);
  const [simSpeed, setSimSpeed] = useState<0.5 | 1 | 2>(1);
  const [simResetKey, setSimResetKey] = useState(0);
  const [scrubPct, setScrubPct] = useState<number | null>(null);
  const [scrubVersion, setScrubVersion] = useState(0);
  const [hud, setHud] = useState<SimHudState>({
    phase: 'idle',
    progressPct: 0,
    movesDone: 0,
    extraMinutes: 0,
    narration: 'Pilih kontainer lalu klik Simulasi Ambil RTG untuk melihat gerakan bongkar ulang.',
  });

  useEffect(() => {
    setZoneFilter('ALL');
    setBuildPlaying(false);
    setPlaybackTab('build');
    setBuildStep(initialBuildEmpty ? 0 : plan.containers.length);
    setBuildSpeed(plan.containers.length > 200 ? 18 : 2);
    setBuildSyncTick((t) => t + 1);
  }, [plan, initialBuildEmpty]);

  const setManualBuildStep = (next: number) => {
    const clamped = Math.max(0, Math.min(totalN, Math.round(next)));
    setBuildPlaying(false);
    setBuildStep(clamped);
    setBuildSyncTick((t) => t + 1);
  };

  // Pintasan keyboard untuk demo 3D: Spasi (Putar/Jeda), Panah Kiri/Kanan (-1 / +1 kontainer)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || target?.isContentEditable) {
        return;
      }
      if (playbackTab === 'build') {
        if (e.code === 'Space') {
          e.preventDefault();
          setBuildPlaying((playing) => {
            if (playing) return false;
            setBuildStep((cur) => {
              if (cur >= totalN) {
                setBuildSyncTick((t) => t + 1);
                return 0;
              }
              return cur;
            });
            return true;
          });
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setBuildPlaying(false);
          setBuildStep((cur) => Math.max(0, Math.round(cur) - 1));
          setBuildSyncTick((t) => t + 1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setBuildPlaying(false);
          setBuildStep((cur) => Math.min(totalN, Math.round(cur) + 1));
          setBuildSyncTick((t) => t + 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playbackTab, totalN]);

  const visibleContainers = useMemo(() => {
    if (zoneFilter === 'ALL') return plan.containers;
    return plan.containers.filter((c) => {
      if (c.queued) return false;
      const slot = slotForMode(c, viewMode);
      return slot?.blockId === zoneFilter;
    });
  }, [plan.containers, zoneFilter, viewMode]);

  const selected = useMemo(
    () => plan.containers.find((c) => c.id === selectedId) ?? plan.containers.find((c) => !c.queued) ?? plan.containers[0] ?? null,
    [plan.containers, selectedId],
  );

  useEffect(() => {
    setSimPlaying(false);
    setScrubPct(null);
    const slot = selected ? slotForMode(selected, viewMode) : null;
    setHud({
      phase: 'idle',
      progressPct: 0,
      movesDone: 0,
      extraMinutes: 0,
      narration: selected?.queued
        ? `Kontainer ${selected.containerNumber} berada di Antrean Overflow #${selected.queuePosition}.`
        : selected && slot
          ? `${selected.containerNumber} (${selected.size}ft) di Blok ${slot.blockId} B${slot.bay}·R${slot.row}·T${slot.tier} — ${slot.rehandlingMoves} penghalang.`
          : 'Siap menjalankan simulasi pengambilan RTG.',
    });
  }, [viewMode, selected?.id, plan]);

  useEffect(() => {
    if (focusTrigger > 0 && selected) {
      setPreset('focus');
      setPresetVersion((v) => v + 1);
    }
  }, [focusTrigger, selected?.id]);

  // Statistik live saat penyusunan 1-per-1 (0 -> N)
  const liveBuildStats = useMemo(() => {
    const k = Math.min(totalN, Math.max(0, Math.floor(buildStep)));
    const slice = plan.containers.slice(0, k);
    let placedCount = 0;
    let placedTeu = 0;
    let queuedCount = 0;
    let queuedTeu = 0;
    for (const c of slice) {
      if (c.queued) {
        queuedCount++;
        queuedTeu += c.teu;
      } else {
        placedCount++;
        placedTeu += c.teu;
      }
    }
    const ratio = plan.ews.capacityTeu > 0 ? placedTeu / plan.ews.capacityTeu : 0;
    const status =
      queuedCount > 0
        ? 'OVERFLOW'
        : ratio >= 0.85
          ? 'KRITIS'
          : ratio >= 0.75
            ? 'WASPADA'
            : 'AMAN';
    const latest = k > 0 ? plan.containers[k - 1] : null;
    let narration = 'Yard kosong (0 kontainer). Klik "Putar dari Kosong" atau "+1" untuk menyusun satu per satu.';
    if (latest) {
      const tsShort = latest.fifoSortTimestamp ? latest.fifoSortTimestamp.replace('T', ' ').slice(5, 16) : '–';
      if (latest.queued) {
        narration = `[#${k}/${totalN}] KAPASITAS PENUH! ${latest.containerNumber} (${latest.size}ft, tiba ${tsShort}) dialihkan ke Antrean Overflow #${latest.queuePosition} di luar Gate #1.`;
      } else {
        const sl = slotForMode(latest, viewMode);
        const algoReason =
          viewMode === 'before'
            ? `Manual FIFO (tiba ${tsShort}) → tumpukan terendah sesama ${latest.size}ft di B${sl?.bay}·R${sl?.row}·T${sl?.tier}`
            : viewMode === 'xgboost'
              ? `XGBoost (${fmt1(latest.xgbPredictedDwellHours)}j · ${latest.xgbCluster}) → Blok ${sl?.blockId} B${sl?.bay}·R${sl?.row}·T${sl?.tier} (sesama ${latest.size}ft)`
              : `LightGBM q50 (${fmt1(latest.predictedDwellHours)}j · ${latest.cluster}) → Blok ${sl?.blockId} B${sl?.bay}·R${sl?.row}·T${sl?.tier} (LIFO sesama ${latest.size}ft)`;
        narration = `[#${k}/${totalN}] ${latest.containerNumber} (${latest.size}ft · ${latest.shippingLine}): ${algoReason}.`;
      }
    }
    return { k, placedCount, placedTeu, queuedCount, queuedTeu, pct: Math.round(ratio * 1000) / 10, status, narration };
  }, [buildStep, plan.containers, plan.ews.capacityTeu, totalN, viewMode]);

  const spanX = plan.grid.bays * ISO_668.BAY_PITCH + 14 + (plan.overflowQueue.length > 0 ? 34 : 0);
  const spanZ = plan.grid.rows * ISO_668.ROW_PITCH + 10;
  const maxSpan = Math.max(spanX, spanZ);

  const defaultPos = useMemo<[number, number, number]>(
    () => [maxSpan * 0.14, Math.min(260, maxSpan * 0.4), Math.min(360, maxSpan * 0.56)],
    [maxSpan],
  );
  const defaultTarget = useMemo<[number, number, number]>(() => [0, 1.5, 0], []);

  const triggerPreset = (next: CameraPreset) => {
    setPreset(next);
    setPresetVersion((v) => v + 1);
  };

  const isHybridActive = plan.summary.placedContainers > DETAILED_THRESHOLD;

  return (
    <div className="overflow-hidden rounded-xl border border-border-default bg-bg-sunken">
      {/* Toolbar 3D: pemilih 3 algoritma + kontrol tampilan inset */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-bg-surface px-3 py-2.5 text-xs">
        <div
          className="inline-flex flex-wrap rounded-lg border border-border-default bg-bg-sunken p-0.5"
          role="group"
          aria-label="Pilih skenario algoritma 3D"
        >
          <button
            type="button"
            onClick={() => onViewModeChange('before')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              viewMode === 'before'
                ? 'bg-danger-subtle text-danger-text ring-1 ring-danger-border'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
            1. Manual (FIFO)
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('xgboost')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              viewMode === 'xgboost'
                ? 'bg-warn-subtle text-warn-text ring-1 ring-warn-border'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" aria-hidden />
            2. XGBoost
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('after')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              viewMode === 'after'
                ? 'bg-safe-subtle text-safe-text ring-1 ring-safe-border'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
            3. LightGBM (Utama)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-text-secondary">
            Warna
            <select
              value={colorMode}
              onChange={(e) => setColorMode(e.target.value as CompareColorMode)}
              className="min-h-8 rounded-md border border-border-default bg-bg-sunken px-2 text-xs text-text-primary hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="company">Perusahaan</option>
              <option value="cluster">Klaster ML</option>
              <option value="risk">Risiko Blokir</option>
              <option value="algodiff">Beda LGB vs XGB</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-[11px] text-text-secondary">
            Kamera
            <select
              value={preset}
              onChange={(e) => triggerPreset(e.target.value as CameraPreset)}
              className="min-h-8 rounded-md border border-border-default bg-bg-sunken px-2 text-xs text-text-primary hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="iso">Isometrik</option>
              <option value="top">Tampak Atas</option>
              <option value="tier">Tampak Samping (Tier)</option>
              <option value="focus">Fokus Kontainer</option>
            </select>
          </label>

          <button
            type="button"
            onClick={() => setShowBicLabels((v) => !v)}
            aria-pressed={showBicLabels}
            className={`inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              showBicLabels
                ? 'border-accent-border bg-accent-subtle text-accent-text'
                : 'border-border-default bg-bg-sunken text-text-secondary hover:border-border-strong hover:text-text-primary'
            }`}
          >
            <Tag className="h-3 w-3" aria-hidden />
            BIC
          </button>
        </div>
      </div>

      {/* Filter zona hanya tampil pada skala besar (>200 unit) agar layar tetap bersih */}
      {plan.summary.placedContainers > 200 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-bg-page/70 px-3 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter zona blok 3D">
            <Layers className="mr-1 h-3.5 w-3.5 text-text-secondary" aria-hidden />
            <button
              type="button"
              onClick={() => setZoneFilter('ALL')}
              className={`cursor-pointer rounded px-2 py-0.5 font-medium ${
                zoneFilter === 'ALL' ? 'bg-accent-solid text-text-on-accent' : 'text-text-secondary hover:bg-bg-raised'
              }`}
            >
              Semua Zona ({plan.summary.placedContainers})
            </button>
            {plan.blockBreakdown.map((b) => (
              <button
                key={b.blockId}
                type="button"
                onClick={() => setZoneFilter(b.blockId as 'I' | 'L' | 'P')}
                className={`cursor-pointer rounded px-2 py-0.5 font-mono ${
                  zoneFilter === b.blockId
                    ? 'bg-accent-solid text-text-on-accent'
                    : 'text-text-secondary hover:bg-bg-raised'
                }`}
              >
                Blok {b.blockId} ({b.placedCount})
              </button>
            ))}
          </div>
          <span className="font-mono text-[10px] text-text-secondary">
            Hybrid Instanced 60 FPS · {plan.summary.placedContainers} terpasang
          </span>
        </div>
      )}

      {/* Kanvas 3D interaktif */}
      <div className="relative h-[330px] w-full sm:h-[365px]">
        <WebGLBoundary
          fallback={
            <div className="flex h-full items-center justify-center p-6 text-center text-xs text-text-secondary">
              WebGL tidak aktif pada peramban ini.
            </div>
          }
        >
          <Canvas
            shadows={!isHybridActive}
            dpr={[1, 2]}
            frameloop="demand"
            camera={{ position: defaultPos, fov: 35, near: 0.5, far: Math.max(900, maxSpan * 4.5) }}
            gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.08 }}
          >
            <BatchSceneContent
              plan={plan}
              visibleContainers={visibleContainers}
              viewMode={viewMode}
              colorMode={colorMode}
              showBicLabels={showBicLabels}
              selectedId={selected?.id ?? null}
              trackedCompany={trackedCompany}
              playbackTab={playbackTab}
              buildPlaying={buildPlaying}
              buildSpeed={buildSpeed}
              buildStepProp={buildStep}
              buildSyncTick={buildSyncTick}
              onBuildStepChange={(stepInt) => setBuildStep(stepInt)}
              onBuildComplete={() => {
                setBuildPlaying(false);
                setBuildStep(totalN);
              }}
              simPlaying={simPlaying}
              simSpeed={simSpeed}
              simResetKey={simResetKey}
              scrubPct={scrubPct}
              scrubVersion={scrubVersion}
              preset={preset}
              presetVersion={presetVersion}
              defaultPos={defaultPos}
              defaultTarget={defaultTarget}
              onSelect={onSelect}
              onHover={setHovered}
              onHudUpdate={setHud}
              onSimComplete={() => setSimPlaying(false)}
            />
          </Canvas>
        </WebGLBoundary>

        {/* Overlay kiri atas: status algoritma & jaminan keselamatan ISO 668 */}
        <div className="pointer-events-none absolute top-2.5 left-3 flex flex-wrap items-center gap-2 text-[11px]">
          <span
            className={`rounded-md border px-2.5 py-1 font-mono font-semibold backdrop-blur-sm ${
              viewMode === 'before'
                ? 'border-danger-border bg-danger-subtle/90 text-danger-text'
                : viewMode === 'xgboost'
                  ? 'border-warn-border bg-warn-subtle/90 text-warn-text'
                  : 'border-safe-border bg-safe-subtle/90 text-safe-text'
            }`}
          >
            {viewMode === 'before'
              ? `MANUAL FIFO · ${plan.summary.manualRehandlingMoves}× re-handling`
              : viewMode === 'xgboost'
                ? `XGBOOST · ${plan.summary.xgbRehandlingMoves}× re-handling`
                : `LIGHTGBM + K-PROTOTYPES · ${plan.summary.dockSenseRehandlingMoves}× re-handling`}
          </span>
          {plan.safetyCheck?.iso668Compliant && (
            <span className="inline-flex items-center gap-1 rounded-md border border-safe-border bg-bg-page/88 px-2 py-1 font-mono text-safe-text backdrop-blur-sm">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
              ISO 668: 0 tumpuk 40ft/20ft
            </span>
          )}
          {trackedCompany && (
            <span className="rounded-md border border-accent-border bg-accent-subtle/90 px-2 py-1 font-mono text-accent-text backdrop-blur-sm">
              Perusahaan: {trackedCompany}
            </span>
          )}
        </div>

        {/* Tooltip hover bawah */}
        {hovered && (
          <div className="pointer-events-none absolute inset-x-3 bottom-2.5 text-[11px]">
            <div className="inline-block rounded border border-border-subtle/80 bg-bg-page/90 px-2.5 py-1 text-text-secondary backdrop-blur-sm">
              <strong className="font-mono text-text-primary">{hovered.containerNumber}</strong> ({hovered.size}ft) · FIFO #
              {hovered.fifoSequence} · {hovered.companyName} · LGB{' '}
              <strong className="font-mono text-safe-text">{fmt1(hovered.predictedDwellHours)}j</strong> vs XGB{' '}
              <strong className="font-mono text-warn-text">{fmt1(hovered.xgbPredictedDwellHours)}j</strong>
            </div>
          </div>
        )}
      </div>

      {/* Dek Pemutar Simulasi 3D: Tab A (Susun Dari Kosong 1-per-1) & Tab B (Simulasi Ambil RTG) */}
      <div className="border-t border-border-subtle bg-bg-surface px-3.5 py-3">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-border-default bg-bg-sunken p-0.5 text-xs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={playbackTab === 'build'}
              onClick={() => {
                setSimPlaying(false);
                setPlaybackTab('build');
              }}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                playbackTab === 'build' ? 'bg-accent-solid text-text-on-accent' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              Susun Dari Kosong (1 per 1)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={playbackTab === 'pickup'}
              onClick={() => {
                setBuildPlaying(false);
                setBuildStep(totalN);
                setBuildSyncTick((t) => t + 1);
                setPlaybackTab('pickup');
              }}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                playbackTab === 'pickup' ? 'bg-accent-solid text-text-on-accent' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              Simulasi Ambil RTG
            </button>
          </div>

          {playbackTab === 'build' ? (
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular">
              <span className="text-text-secondary">
                Susun: <strong className="text-text-primary">{liveBuildStats.k}/{totalN}</strong>
              </span>
              <span className="text-text-secondary">
                Okupansi:{' '}
                <strong
                  className={
                    liveBuildStats.status === 'OVERFLOW' || liveBuildStats.status === 'KRITIS'
                      ? 'text-danger-text'
                      : liveBuildStats.status === 'WASPADA'
                        ? 'text-warn-text'
                        : 'text-safe-text'
                  }
                >
                  {liveBuildStats.placedTeu}/{plan.ews.capacityTeu} TEU ({liveBuildStats.pct}% · {liveBuildStats.status})
                </strong>
              </span>
              {liveBuildStats.queuedCount > 0 && (
                <span className="rounded bg-danger-subtle px-1.5 py-0.5 font-semibold text-danger-text">
                  +{liveBuildStats.queuedCount} antre
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-xs tabular">
              <span className="text-text-secondary">
                Re-handling:{' '}
                <strong className={hud.movesDone > 0 ? 'font-mono text-danger-text' : 'font-mono text-safe-text'}>
                  {hud.movesDone}× (+{fmt1(hud.extraMinutes)} mnt)
                </strong>
              </span>
            </div>
          )}
        </div>

        {playbackTab === 'build' ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (buildPlaying) {
                      setBuildPlaying(false);
                    } else {
                      if (buildStep >= totalN) {
                        setBuildStep(0);
                        setBuildSyncTick((t) => t + 1);
                      }
                      setBuildPlaying(true);
                    }
                  }}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-accent-solid px-3 text-xs font-semibold text-text-on-accent shadow-[0_1px_0_0_oklch(1_0_0/0.16)_inset] hover:bg-accent-solid-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {buildPlaying ? <Pause className="h-3.5 w-3.5" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
                  {buildPlaying ? 'Jeda' : buildStep >= totalN || buildStep === 0 ? 'Putar dari Kosong (0 → N)' : 'Lanjutkan'}
                  <span className="ml-1 hidden sm:inline-flex">
                    <Kbd className="border-text-on-accent/30 bg-bg-page/25 text-text-on-accent">Space</Kbd>
                  </span>
                </button>
                <button
                  type="button"
                  title="Mundur 1 kontainer (Panah Kiri)"
                  disabled={buildStep <= 0}
                  onClick={() => setManualBuildStep(buildStep - 1)}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-border-default bg-bg-raised px-2.5 font-mono text-xs text-text-primary hover:border-border-strong hover:bg-bg-hover disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <SkipBack className="h-3 w-3" aria-hidden /> -1
                </button>
                <button
                  type="button"
                  title="Maju 1 kontainer (Panah Kanan)"
                  disabled={buildStep >= totalN}
                  onClick={() => setManualBuildStep(buildStep + 1)}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-border-default bg-bg-raised px-2.5 font-mono text-xs text-text-primary hover:border-border-strong hover:bg-bg-hover disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  +1 <SkipForward className="h-3 w-3" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => setManualBuildStep(0)}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-border-default bg-bg-sunken px-2.5 text-xs text-text-secondary hover:border-border-strong hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden /> Kosong (0)
                </button>
                <button
                  type="button"
                  onClick={() => setManualBuildStep(totalN)}
                  className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border-default bg-bg-sunken px-2.5 text-xs text-text-secondary hover:border-border-strong hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Penuh ({totalN})
                </button>
              </div>

              <div className="inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-sunken p-0.5 text-[11px]">
                <span className="px-1.5 text-text-muted">Laju:</span>
                {([1, 2, 6, 18] as const).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => setBuildSpeed(sp)}
                    className={`cursor-pointer rounded-md px-2 py-1 font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      buildSpeed === sp ? 'bg-bg-raised font-semibold text-text-primary' : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {sp}/dtk
                  </button>
                ))}
              </div>
            </div>

            {/* Linimasa penyusunan + meteran okupansi live (75% Waspada / 85% Kritis) */}
            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
              <div className="flex items-center gap-2.5 sm:col-span-8">
                <input
                  type="range"
                  min={0}
                  max={totalN}
                  value={Math.round(buildStep)}
                  aria-label="Linimasa penyusunan kontainer satu per satu dari yard kosong"
                  onChange={(e) => setManualBuildStep(Number(e.target.value))}
                  className="h-1.5 flex-1 cursor-pointer accent-accent-solid"
                />
                <span className="shrink-0 font-mono text-[11px] text-text-secondary tabular">
                  {Math.round(buildStep)} / {totalN}
                </span>
              </div>
              <div className="sm:col-span-4">
                <ThresholdMeter
                  ratio={plan.ews.capacityTeu > 0 ? (liveBuildStats.placedTeu + liveBuildStats.queuedTeu) / plan.ews.capacityTeu : 0}
                  warnAt={0.75}
                  critAt={0.85}
                  label="Okupansi live selama penyusunan"
                />
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-sunken px-3 py-2 text-xs">
              <p className="text-text-primary">{liveBuildStats.narration}</p>
              <span className="hidden shrink-0 items-center gap-1 text-[10px] text-text-muted md:inline-flex">
                <Kbd>←</Kbd> <Kbd>→</Kbd> langkah
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!selected || selected.queued}
                  onClick={() => {
                    if (hud.phase === 'done') {
                      setSimResetKey((k) => k + 1);
                      setTimeout(() => setSimPlaying(true), 20);
                    } else {
                      setSimPlaying((p) => !p);
                    }
                  }}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-accent-solid px-3 text-xs font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {simPlaying ? <Pause className="h-3.5 w-3.5" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
                  {simPlaying ? 'Jeda RTG' : hud.phase === 'done' ? 'Putar Ulang RTG' : 'Simulasi Ambil RTG'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSimPlaying(false);
                    setScrubPct(null);
                    setSimResetKey((k) => k + 1);
                  }}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-border-default bg-bg-sunken px-2.5 text-xs text-text-secondary hover:border-border-strong hover:text-text-primary"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden /> Reset
                </button>
                <div className="inline-flex rounded-lg border border-border-default bg-bg-sunken p-0.5 text-[11px]">
                  {([0.5, 1, 2] as const).map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setSimSpeed(sp)}
                      className={`cursor-pointer rounded-md px-2 py-1 font-mono ${
                        simSpeed === sp ? 'bg-bg-raised font-semibold text-text-primary' : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {sp}×
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-2.5 flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                value={hud.progressPct}
                disabled={!selected || selected.queued}
                aria-label="Linimasa simulasi pengambilan crane RTG"
                onChange={(e) => {
                  setSimPlaying(false);
                  setScrubPct(Number(e.target.value));
                  setScrubVersion((v) => v + 1);
                }}
                className="h-1.5 flex-1 cursor-pointer accent-accent-solid"
              />
              <span className="font-mono text-[11px] text-text-secondary tabular">{hud.progressPct}%</span>
            </div>
            <p className="mt-2 rounded-lg border border-border-subtle bg-bg-sunken px-3 py-2 text-xs text-text-secondary">
              {hud.narration}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
