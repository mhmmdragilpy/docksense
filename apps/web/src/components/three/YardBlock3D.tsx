import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, type ThreeEvent, useThree } from '@react-three/fiber';
import { RotateCcw, Tag } from 'lucide-react';
import type { Cluster, ContainerRow } from '../../lib/types';
import { fmt1 } from '../../lib/format';
import { ContainerMesh3D } from './ContainerMesh3D';
import {
  BLOCK_GATE_INFO,
  CLUSTER_HEX,
  extractPrefix,
  ISO_668,
  resolveLivery,
  slotToWorld,
  type VisualMode,
} from './isoSpec';
import { getBicTagSpriteTexture, getCorrugatedPbrMaps } from './textures';
import {
  CameraRig,
  TerminalLighting,
  WebGLBoundary,
  YardApronSlab,
  type CameraPreset,
} from './YardSceneShared';

interface PlacedContainer {
  row: ContainerRow;
  bay: number;
  rowIdx: number;
  tier: number;
  worldPos: [number, number, number];
}

function deterministicJitter(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) | 0;
  return ((Math.abs(h) % 100) / 100 - 0.5) * 0.085;
}

/**
 * Layer InstancedMesh berperforma tinggi (1 draw-call per ukuran 20ft/40ft)
 * menggunakan peta PBR baja bergelombang Corten + albedo rangka struktural netral
 * sehingga setiap peti kemas tampak terpisah, bergelombang, dan realistis.
 */
function InstancedContainerLayer({
  items,
  size,
  mode,
  hoveredId,
  dimmed = false,
  onHover,
  onSelect,
}: {
  items: PlacedContainer[];
  size: 20 | 40;
  mode: VisualMode;
  hoveredId: string | null;
  dimmed?: boolean;
  onHover: (c: PlacedContainer | null) => void;
  onSelect: (c: ContainerRow) => void;
}) {
  const { invalidate } = useThree();
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const spec = size === 40 ? ISO_668.FT40 : ISO_668.FT20;
  const pbr = useMemo(() => getCorrugatedPbrMaps(), []);

  // Sedikit inset 0,06m agar garis sambungan fisik antar peti kemas terlihat jelas
  const geometry = useMemo(
    () => new THREE.BoxGeometry(spec.length - 0.06, spec.height - 0.04, spec.width - 0.06),
    [spec.length, spec.height, spec.width],
  );

  // Array 6 material: dinding samping memakai albedo bergelombang+rel+corner-casting, atap memakai albedo atap
  const materials = useMemo(() => {
    const common = {
      color: '#ffffff',
      metalness: mode === 'cluster' ? 0.25 : 0.4,
      roughness: mode === 'cluster' ? 0.52 : 0.58,
      transparent: dimmed,
      opacity: dimmed ? 0.34 : 1,
    };
    const sideMat = new THREE.MeshStandardMaterial({
      ...common,
      map: pbr.instancedSideAlbedo,
      normalMap: pbr.sideNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: pbr.sideRoughness,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      ...common,
      map: pbr.instancedRoofAlbedo,
      normalMap: pbr.roofNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: pbr.roofRoughness,
    });
    return [sideMat, sideMat, roofMat, roofMat, sideMat, sideMat];
  }, [mode, pbr, dimmed]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      const seen = new Set<THREE.Material>();
      for (const m of materials) {
        if (!seen.has(m)) {
          m.dispose();
          seen.add(m);
        }
      }
    };
  }, [geometry, materials]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(...it.worldPos);
      const isHovered = it.row.id === hoveredId;
      dummy.scale.setScalar(isHovered ? 1.018 : 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      const zone: Cluster = it.row.kprotoZone ?? it.row.predictedCluster ?? 'MEDIUM';
      const baseHex =
        mode === 'cluster'
          ? CLUSTER_HEX[zone].body
          : resolveLivery(it.row.containerNumber, it.row.shippingLine).body;

      color.set(baseHex);
      // Variasi pelapukan cat baja tipis per kontainer di mode realistik agar tumpukan tampak organik
      if (mode === 'realistic') {
        color.offsetHSL(0, 0, deterministicJitter(it.row.containerNumber));
      }
      if (isHovered) color.offsetHSL(0, 0.06, 0.16);
      if (dimmed) color.multiplyScalar(0.55);
      mesh.setColorAt(i, color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [items, mode, hoveredId, dimmed, invalidate]);

  if (items.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, materials, items.length]}
      castShadow
      receiveShadow
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        if (e.instanceId != null && items[e.instanceId]) {
          onSelect(items[e.instanceId].row);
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

function BicSpriteLabel({
  placed,
  tone,
}: {
  placed: PlacedContainer;
  tone: 'neutral' | 'accent' | 'company' | 'danger' | 'safe';
}) {
  const livery = resolveLivery(placed.row.containerNumber, placed.row.shippingLine);
  const dwellTxt = placed.row.predictedDwellHours != null ? `${fmt1(placed.row.predictedDwellHours)}j` : '–';
  const sub = `${livery.name} · B${placed.bay}R${placed.rowIdx}T${placed.tier} · ${dwellTxt}`;
  const tex = useMemo(
    () => getBicTagSpriteTexture(placed.row.containerNumber, sub, tone),
    [placed.row.containerNumber, sub, tone],
  );
  const [x, y, z] = placed.worldPos;
  return (
    <sprite position={[x, y + ISO_668.FT40.height / 2 + 1.35, z]} scale={[6.4, 1.48, 1]} renderOrder={999}>
      <spriteMaterial map={tex} transparent depthTest={false} depthWrite={false} />
    </sprite>
  );
}

export function YardBlock3D({
  containers,
  blockId,
  maxBays,
  maxRows,
  maxTiers,
  selectedId,
  trackedCompany = null,
  focusTrigger = 0,
  onSelect,
}: {
  containers: ContainerRow[];
  blockId: string;
  maxBays?: number;
  maxRows?: number;
  maxTiers: number;
  selectedId?: string | null;
  trackedCompany?: string | null;
  focusTrigger?: number;
  onSelect: (c: ContainerRow) => void;
}) {
  const [visualMode, setVisualMode] = useState<VisualMode>('realistic');
  const [showBicLabels, setShowBicLabels] = useState(true);
  const [preset, setPreset] = useState<CameraPreset>('iso');
  const [presetVersion, setPresetVersion] = useState(0);
  const [hovered, setHovered] = useState<PlacedContainer | null>(null);

  const { placed, bays, rowsN } = useMemo(() => {
    const extBays = Math.max(0, ...containers.map((r) => r.bay ?? 0));
    const extRows = Math.max(0, ...containers.map((r) => r.row ?? 0));
    const capBays = Math.max(4, maxBays ?? 8);
    const capRows = Math.max(4, maxRows ?? 6);
    const safeTiers = Math.max(1, maxTiers);

    // Pastikan pelat beton selalu cukup besar menampung koordinat tertinggi di DB (zero overflow!)
    const gridRows = Math.max(capRows, extRows);
    const stacks = new Map<string, ContainerRow[]>();

    let autoIdx = 0;
    const perFloor = capBays * capRows;

    for (const c of containers) {
      let b: number;
      let r: number;
      if (c.bay != null && c.row != null) {
        b = c.bay;
        r = c.row;
      } else {
        // Kontainer tanpa slot eksplisit (mis. pasca-reassign) ditumpuk rapi per tier dalam kapasitas blok
        const floorPos = autoIdx % perFloor;
        b = Math.floor(floorPos / capRows) + 1;
        r = (floorPos % capRows) + 1;
        autoIdx++;
      }
      const k = `${b}:${r}`;
      stacks.set(k, [...(stacks.get(k) ?? []), c]);
    }

    const out: PlacedContainer[] = [];
    let maxUsedBay = Math.max(extBays, 4);
    let maxUsedRow = gridRows;

    for (const [k, list] of stacks) {
      const [bStr, rStr] = k.split(':');
      const b = Number(bStr);
      const r = Number(rStr);
      if (b > maxUsedBay) maxUsedBay = b;
      if (r > maxUsedRow) maxUsedRow = r;
      const sorted = [...list].sort((a, bRow) => (a.tier ?? 0) - (bRow.tier ?? 0));
      sorted.forEach((c, idx) => {
        const tier = c.tier ?? idx + 1;
        out.push({
          row: c,
          bay: b,
          rowIdx: r,
          tier: Math.min(Math.max(1, tier), safeTiers + 2),
          worldPos: [0, 0, 0],
        });
      });
    }

    const finalBays = Math.max(6, Math.min(capBays, Math.max(maxUsedBay, 6)));
    const finalRows = Math.max(4, Math.min(Math.max(capRows, maxUsedRow), Math.max(maxUsedRow, 6)));

    for (const p of out) {
      p.worldPos = slotToWorld(p.bay, p.rowIdx, p.tier, p.row.size, finalBays, finalRows);
    }
    return { placed: out, bays: finalBays, rowsN: finalRows };
  }, [containers, maxBays, maxRows, maxTiers]);

  const selectedPlaced = useMemo(() => placed.find((p) => p.row.id === selectedId) ?? null, [placed, selectedId]);
  const cleanCompany = trackedCompany?.trim().toUpperCase() || null;

  const { detailedPlaced, instanced20, instanced40, topLabelPlaced } = useMemo(() => {
    const detailed: PlacedContainer[] = [];
    const detailedIds = new Set<string>();
    if (selectedPlaced) {
      detailed.push(selectedPlaced);
      detailedIds.add(selectedPlaced.row.id);
    }
    if (cleanCompany) {
      for (const p of placed) {
        if (detailedIds.has(p.row.id)) continue;
        const prefix = extractPrefix(p.row.containerNumber, p.row.shippingLine);
        if (prefix === cleanCompany && detailed.length < 36) {
          detailed.push(p);
          detailedIds.add(p.row.id);
        }
      }
    }

    const i20: PlacedContainer[] = [];
    const i40: PlacedContainer[] = [];
    for (const p of placed) {
      if (detailedIds.has(p.row.id)) continue;
      if (p.row.size < 40) i20.push(p);
      else i40.push(p);
    }

    // Maks 1 label BIC per bay (atau maks 6-8 unit perusahaan terlacak) agar bebas tumpang tindih
    const topByBay = new Map<number, PlacedContainer>();
    for (const p of placed) {
      const cur = topByBay.get(p.bay);
      if (!cur || p.tier > cur.tier || (p.tier === cur.tier && p.rowIdx < cur.rowIdx)) {
        topByBay.set(p.bay, p);
      }
    }
    const labels: PlacedContainer[] = [];
    const labelIds = new Set<string>();
    if (selectedPlaced) {
      labels.push(selectedPlaced);
      labelIds.add(selectedPlaced.row.id);
    }
    if (cleanCompany) {
      // Ambil maksimal 1 label per bay dari perusahaan yang dilacak agar rapi & tidak saling menindih
      const compByBay = new Map<number, PlacedContainer>();
      for (const p of detailed) {
        if (labelIds.has(p.row.id)) continue;
        const cur = compByBay.get(p.bay);
        if (!cur || p.tier > cur.tier) compByBay.set(p.bay, p);
      }
      for (const p of compByBay.values()) {
        if (labels.length >= 8) break;
        labels.push(p);
        labelIds.add(p.row.id);
      }
    } else {
      const bayTops = [...topByBay.values()].sort((a, b) => a.bay - b.bay);
      const stride = Math.max(1, Math.ceil(bayTops.length / 6));
      for (let i = 0; i < bayTops.length; i += stride) {
        const t = bayTops[i];
        if (!labelIds.has(t.row.id)) {
          labels.push(t);
          labelIds.add(t.row.id);
        }
      }
    }
    return { detailedPlaced: detailed, instanced20: i20, instanced40: i40, topLabelPlaced: labels };
  }, [placed, selectedPlaced, cleanCompany]);

  useEffect(() => {
    if (focusTrigger > 0 && selectedPlaced) {
      setPreset('focus');
      setPresetVersion((v) => v + 1);
    }
  }, [focusTrigger, selectedPlaced]);

  const spanX = bays * ISO_668.BAY_PITCH + 14;
  const spanZ = rowsN * ISO_668.ROW_PITCH + 10;
  const maxSpan = Math.max(spanX, spanZ);
  const shadowSpan = Math.max(40, maxSpan * 0.72);

  // Kamera otomatis membidik seluruh blok dengan margin lega di kiri-kanan
  const defaultPos = useMemo<[number, number, number]>(
    () => [maxSpan * 0.28, maxSpan * 0.48, maxSpan * 0.72],
    [maxSpan],
  );
  const defaultTarget = useMemo<[number, number, number]>(() => [0, 2.2, 0], []);

  const triggerPreset = (next: CameraPreset) => {
    setPreset(next);
    setPresetVersion((v) => v + 1);
  };

  if (containers.length === 0) {
    return (
      <p className="flex h-44 items-center justify-center rounded-lg border border-dashed border-border-default text-xs text-text-secondary">
        Belum ada kontainer berposisi di blok {blockId}. Unggah manifest untuk mengisi tampilan 3D.
      </p>
    );
  }

  const blockInfo = BLOCK_GATE_INFO[blockId];

  return (
    <div className="overflow-hidden rounded-lg border border-border-default bg-bg-raised">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-bg-surface/80 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-text-secondary">
          <span className="font-mono font-semibold text-text-primary">
            {containers.length} kontainer · {bays} bay × {rowsN} row
          </span>
          {blockInfo && <span className="hidden sm:inline">· {blockInfo.distanceLabel}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-md border border-border-default bg-bg-page p-0.5" role="group" aria-label="Mode warna 3D yard">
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
          <button
            type="button"
            onClick={() => setShowBicLabels((v) => !v)}
            aria-pressed={showBicLabels}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              showBicLabels
                ? 'border-accent-border bg-accent-subtle text-accent-text'
                : 'border-border-default bg-bg-page text-text-secondary hover:text-text-primary'
            }`}
          >
            <Tag className="h-3 w-3" aria-hidden />
            Label BIC
          </button>
          <div className="inline-flex rounded-md border border-border-default bg-bg-page p-0.5" role="group" aria-label="Kamera 3D yard">
            {(
              [
                ['iso', 'Iso'],
                ['top', 'Atas'],
                ['tier', 'Tier'],
                ...(selectedPlaced ? ([['focus', 'Terpilih']] as const) : []),
              ] as Array<[CameraPreset, string]>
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
              aria-label="Reset kamera yard 3D"
              onClick={() => triggerPreset('iso')}
              className="cursor-pointer rounded px-1.5 py-1 text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="h-3 w-3" aria-hidden />
            </button>
          </div>
        </div>
      </div>

      <div className="relative h-[400px] w-full sm:h-[440px]">
        <WebGLBoundary
          fallback={
            <div className="flex h-full items-center justify-center p-6 text-center text-xs text-text-secondary">
              WebGL tidak tersedia di peramban ini. Beralih ke tampilan Peta 2D di atas untuk melihat blok {blockId}.
            </div>
          }
        >
          <Canvas
            shadows
            dpr={[1, 2]}
            frameloop="demand"
            camera={{ position: defaultPos, fov: 30, near: 0.5, far: 600 }}
            gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.08 }}
          >
            <TerminalLighting shadowSpan={shadowSpan} />
            <YardApronSlab bays={bays} rows={rowsN} blockId={blockId} />

            <InstancedContainerLayer
              items={instanced20}
              size={20}
              mode={visualMode}
              hoveredId={hovered?.row.id ?? null}
              dimmed={Boolean(cleanCompany)}
              onHover={setHovered}
              onSelect={onSelect}
            />
            <InstancedContainerLayer
              items={instanced40}
              size={40}
              mode={visualMode}
              hoveredId={hovered?.row.id ?? null}
              dimmed={Boolean(cleanCompany)}
              onHover={setHovered}
              onSelect={onSelect}
            />

            {detailedPlaced.map((p) => {
              const isSelected = p.row.id === selectedId;
              return (
                <ContainerMesh3D
                  key={p.row.id}
                  containerNumber={p.row.containerNumber}
                  size={p.row.size}
                  weightTon={p.row.weightTon}
                  shippingLine={p.row.shippingLine}
                  doctype={p.row.jobDelDoctype}
                  cluster={p.row.kprotoZone ?? p.row.predictedCluster}
                  kprotoCluster={p.row.kprotoCluster}
                  dwellHours={p.row.predictedDwellHours}
                  mode={visualMode}
                  position={p.worldPos}
                  highlighted
                  highlightColor={isSelected ? '#f8fafc' : '#c084fc'}
                  onClick={() => onSelect(p.row)}
                />
              );
            })}

            {showBicLabels &&
              topLabelPlaced.map((p) => {
                const isSelected = p.row.id === selectedId;
                const isCompanyMatch =
                  cleanCompany != null && extractPrefix(p.row.containerNumber, p.row.shippingLine) === cleanCompany;
                return (
                  <BicSpriteLabel
                    key={`bic-${p.row.id}`}
                    placed={p}
                    tone={isSelected ? 'accent' : isCompanyMatch ? 'company' : 'neutral'}
                  />
                );
              })}

            <CameraRig
              preset={preset}
              presetVersion={presetVersion}
              defaultPos={defaultPos}
              defaultTarget={defaultTarget}
              focusTarget={selectedPlaced?.worldPos}
              maxDist={Math.max(140, maxSpan * 2.4)}
            />
          </Canvas>
        </WebGLBoundary>

        <div className="pointer-events-none absolute inset-x-3 bottom-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="rounded border border-border-subtle/80 bg-bg-page/85 px-2.5 py-1 text-text-secondary backdrop-blur-sm">
            {hovered ? (
              <span>
                <strong className="font-mono text-text-primary">{hovered.row.containerNumber}</strong> · {hovered.row.size}ft ·{' '}
                {fmt1(hovered.row.weightTon)}t · B{hovered.bay} R{hovered.rowIdx} T{hovered.tier} ·{' '}
                {hovered.row.predictedDwellHours != null ? `${fmt1(hovered.row.predictedDwellHours)} jam` : '–'}
                {hovered.row.kprotoCluster != null ? ` · C${hovered.row.kprotoCluster}` : ''}
              </span>
            ) : selectedPlaced ? (
              <span>
                Terpilih: <strong className="font-mono text-text-primary">{selectedPlaced.row.containerNumber}</strong> (B
                {selectedPlaced.bay} R{selectedPlaced.rowIdx} T{selectedPlaced.tier}) · klik kontainer lain untuk inspeksi
              </span>
            ) : (
              <span>Klik peti kemas 3D untuk membuka detail prediksi & klaster · seret untuk putar · gulir untuk zoom</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
