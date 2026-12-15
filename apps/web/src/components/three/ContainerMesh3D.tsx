import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Edges } from '@react-three/drei';
import type { Cluster } from '../../lib/types';
import { CLUSTER_HEX, containerSpec, ISO_668, resolveLivery, type VisualMode } from './isoSpec';
import {
  createContainerDoorTexture,
  createContainerRoofTexture,
  createContainerSideTexture,
  getCorrugatedPbrMaps,
} from './textures';

export interface ContainerMesh3DProps {
  containerNumber: string;
  size: number;
  weightTon: number;
  shippingLine?: string | null;
  doctype?: string | null;
  cluster?: Cluster | null;
  kprotoCluster?: number | null;
  dwellHours?: number | null;
  mode: VisualMode;
  position?: [number, number, number];
  highlighted?: boolean;
  highlightColor?: string;
  overrideBodyColor?: string | null;
  opacity?: number;
  onClick?: () => void;
  onPointerOver?: () => void;
  onPointerOut?: () => void;
}

/**
 * Model peti kemas ISO 668 presisi tinggi (skala 1:1 dalam meter):
 * - Bodi baja bergelombang PBR (normalMap + roughnessMap)
 * - 8 ISO corner castings besi cor di setiap sudut
 * - Rangka top/bottom rails & corner posts struktural (memberi siluet nyata)
 * - 4 batang pengunci baja vertikal (locking bars) pada pintu ganda belakang
 * - Stensil BIC code, tipe ukuran ISO, berat kotor, dan plakat klaster K-Prototypes live
 */
export function ContainerMesh3D({
  containerNumber,
  size,
  weightTon,
  shippingLine,
  doctype,
  cluster,
  kprotoCluster,
  dwellHours,
  mode,
  position = [0, 0, 0],
  highlighted = false,
  highlightColor,
  overrideBodyColor = null,
  opacity = 1,
  onClick,
  onPointerOver,
  onPointerOut,
}: ContainerMesh3DProps) {
  const spec = containerSpec(size);
  const L = spec.length;
  const W = spec.width;
  const H = spec.height;
  const c = ISO_668.CORNER_CASTING;

  const pbr = useMemo(() => getCorrugatedPbrMaps(), []);

  const sideTex = useMemo(
    () =>
      createContainerSideTexture({
        containerNumber,
        size,
        weightTon,
        shippingLine,
        doctype,
        cluster,
        kprotoCluster,
        dwellHours,
        mode,
        overrideBodyColor,
      }),
    [containerNumber, size, weightTon, shippingLine, doctype, cluster, kprotoCluster, dwellHours, mode, overrideBodyColor],
  );

  const doorTex = useMemo(
    () =>
      createContainerDoorTexture({
        containerNumber,
        size,
        weightTon,
        shippingLine,
        doctype,
        cluster,
        kprotoCluster,
        dwellHours,
        mode,
        overrideBodyColor,
      }),
    [containerNumber, size, weightTon, shippingLine, doctype, cluster, kprotoCluster, dwellHours, mode, overrideBodyColor],
  );

  const roofTex = useMemo(
    () =>
      createContainerRoofTexture({
        containerNumber,
        size,
        weightTon,
        shippingLine,
        doctype,
        cluster,
        kprotoCluster,
        dwellHours,
        mode,
        overrideBodyColor,
      }),
    [containerNumber, size, weightTon, shippingLine, doctype, cluster, kprotoCluster, dwellHours, mode, overrideBodyColor],
  );

  const prevTexRef = useRef<{ side: THREE.CanvasTexture; door: THREE.CanvasTexture; roof: THREE.CanvasTexture } | null>(null);
  useEffect(() => {
    const prev = prevTexRef.current;
    if (prev) {
      if (prev.side !== sideTex) prev.side.dispose();
      if (prev.door !== doorTex) prev.door.dispose();
      if (prev.roof !== roofTex) prev.roof.dispose();
    }
    prevTexRef.current = { side: sideTex, door: doorTex, roof: roofTex };
    sideTex.needsUpdate = true;
    doorTex.needsUpdate = true;
    roofTex.needsUpdate = true;
  }, [sideTex, doorTex, roofTex]);

  const livery = resolveLivery(containerNumber, shippingLine);
  const clusterMeta = cluster ? CLUSTER_HEX[cluster] : null;
  const frameColor = overrideBodyColor ?? (mode === 'cluster' && clusterMeta ? clusterMeta.body : livery.body);
  const edgeCol = highlightColor ?? (clusterMeta ? clusterMeta.edge : '#60a5fa');
  const transparent = opacity < 0.99;

  // Array 6 material sisi BoxGeometry: [+X pintu, -X depan, +Y atap, -Y bawah, +Z samping kanan, -Z samping kiri]
  const materials = useMemo(() => {
    const common = {
      metalness: mode === 'cluster' ? 0.25 : 0.42,
      roughness: mode === 'cluster' ? 0.5 : 0.56,
      transparent,
      opacity,
    };

    const doorMat = new THREE.MeshStandardMaterial({
      ...common,
      map: doorTex,
      roughnessMap: pbr.roofRoughness,
    });
    const frontMat = new THREE.MeshStandardMaterial({
      ...common,
      color: frameColor,
      normalMap: pbr.sideNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: pbr.sideRoughness,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      ...common,
      map: roofTex,
      normalMap: pbr.roofNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: pbr.roofRoughness,
    });
    const bottomMat = new THREE.MeshStandardMaterial({
      color: '#181e28',
      metalness: 0.5,
      roughness: 0.8,
      transparent,
      opacity,
    });
    const sideMat = new THREE.MeshStandardMaterial({
      ...common,
      map: sideTex,
      normalMap: pbr.sideNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: pbr.sideRoughness,
    });

    return [doorMat, frontMat, roofMat, bottomMat, sideMat, sideMat];
  }, [doorTex, sideTex, roofTex, pbr, frameColor, mode, transparent, opacity]);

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

  // Koordinat 8 corner castings ISO
  const corners = useMemo(() => {
    const hx = L / 2 - c.x / 2;
    const hy = H / 2 - c.y / 2;
    const hz = W / 2 - c.z / 2;
    const pts: Array<[number, number, number]> = [];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          pts.push([sx * hx, sy * hy, sz * hz]);
        }
      }
    }
    return pts;
  }, [L, W, H, c.x, c.y, c.z]);

  // Posisi 4 batang pengunci pintu belakang (+X)
  const lockRodOffsets = [-0.74, -0.32, 0.32, 0.74];

  return (
    <group
      position={position}
      onClick={(e) => {
        if (!onClick) return;
        e.stopPropagation();
        onClick();
      }}
      onPointerOver={(e) => {
        if (!onPointerOver) return;
        e.stopPropagation();
        onPointerOver();
      }}
      onPointerOut={(e) => {
        if (!onPointerOut) return;
        e.stopPropagation();
        onPointerOut();
      }}
    >
      {/* Bodi utama sedikit masuk ke dalam rangka struktural agar bevel dan bayangan rangka terlihat */}
      <mesh castShadow receiveShadow material={materials}>
        <boxGeometry args={[L - 0.08, H - 0.12, W - 0.08]} />
      </mesh>

      {/* Rangka balok memanjang atas & bawah (4 longitudinal side rails) */}
      {[-1, 1].map((sy) =>
        [-1, 1].map((sz) => (
          <mesh
            key={`rail-${sy}-${sz}`}
            castShadow
            receiveShadow
            position={[0, sy * (H / 2 - 0.075), sz * (W / 2 - 0.055)]}
          >
            <boxGeometry args={[L - c.x * 1.9, 0.12, 0.11]} />
            <meshStandardMaterial
              color={frameColor}
              metalness={0.5}
              roughness={0.48}
              transparent={transparent}
              opacity={opacity}
            />
          </mesh>
        )),
      )}

      {/* 4 Tiang vertikal sudut (corner posts) */}
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <mesh
            key={`post-${sx}-${sz}`}
            castShadow
            receiveShadow
            position={[sx * (L / 2 - 0.065), 0, sz * (W / 2 - 0.065)]}
          >
            <boxGeometry args={[0.13, H - c.y * 1.9, 0.13]} />
            <meshStandardMaterial
              color={frameColor}
              metalness={0.52}
              roughness={0.46}
              transparent={transparent}
              opacity={opacity}
            />
          </mesh>
        )),
      )}

      {/* 8 ISO Corner Castings baja gelap di setiap sudut */}
      {corners.map(([cx, cy, cz], idx) => (
        <mesh key={`cc-${idx}`} castShadow position={[cx, cy, cz]}>
          <boxGeometry args={[c.x, c.y, c.z]} />
          <meshStandardMaterial
            color="#202836"
            metalness={0.78}
            roughness={0.36}
            transparent={transparent}
            opacity={opacity}
          />
        </mesh>
      ))}

      {/* 4 Batang pengunci baja galvanis pada pintu ganda (+X) */}
      {lockRodOffsets.map((rz, idx) => (
        <group key={`rod-${idx}`} position={[L / 2 + 0.018, 0, rz]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.022, 0.022, H - 0.36, 8]} />
            <meshStandardMaterial
              color="#94a3b8"
              metalness={0.85}
              roughness={0.28}
              transparent={transparent}
              opacity={opacity}
            />
          </mesh>
          {/* Tuas pegangan pengunci */}
          <mesh position={[0.02, -0.35, 0.07]} rotation={[0, 0, Math.PI / 2]}>
            <boxGeometry args={[0.04, 0.2, 0.03]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.8} roughness={0.35} />
          </mesh>
        </group>
      ))}

      {/* Garis tepi tajam untuk kontainer aktif / terpilih atau mode analitik */}
      {(highlighted || mode === 'cluster') && (
        <mesh>
          <boxGeometry args={[L + 0.04, H + 0.04, W + 0.04]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          <Edges
            scale={1}
            threshold={15}
            color={highlighted ? edgeCol : clusterMeta ? clusterMeta.edge : '#64748b'}
            lineWidth={highlighted ? 2.2 : 1.1}
          />
        </mesh>
      )}
    </group>
  );
}
