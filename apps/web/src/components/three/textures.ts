import * as THREE from 'three';
import type { Cluster } from '../../lib/types';
import { CLUSTER_HEX, formatBicNumber, ISO_668, resolveLivery, type VisualMode } from './isoSpec';

interface CorrugatedMaps {
  sideNormal: THREE.CanvasTexture;
  sideRoughness: THREE.CanvasTexture;
  roofNormal: THREE.CanvasTexture;
  roofRoughness: THREE.CanvasTexture;
  instancedSideAlbedo: THREE.CanvasTexture;
  instancedRoofAlbedo: THREE.CanvasTexture;
}

let cachedPbrMaps: CorrugatedMaps | null = null;

/**
 * Membangkitkan peta Normal & Roughness prosedural untuk baja bergelombang Corten ISO.
 * Bentuk gelombang trapesium (bukan sinus buram) agar pantulan cahaya tampak tajam dan realistis.
 * colorSpace = NoColorSpace sesuai spesifikasi Three.js MeshStandardMaterial.
 */
export function getCorrugatedPbrMaps(): CorrugatedMaps {
  if (cachedPbrMaps) return cachedPbrMaps;

  const makeCorrugation = (ridges: number, strength: number, vertical: boolean) => {
    const w = 512;
    const h = 256;
    const nCanvas = document.createElement('canvas');
    nCanvas.width = w;
    nCanvas.height = h;
    const nCtx = nCanvas.getContext('2d')!;
    const nImg = nCtx.createImageData(w, h);

    const rCanvas = document.createElement('canvas');
    rCanvas.width = w;
    rCanvas.height = h;
    const rCtx = rCanvas.getContext('2d')!;
    const rImg = rCtx.createImageData(w, h);

    const span = vertical ? w : h;
    const period = span / ridges;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const u = ((vertical ? x : y) % period) / period;
        // Profil trapesium ISO: 0..0.15 lereng naik, 0.15..0.48 puncak datar, 0.48..0.63 lereng turun, 0.63..1.0 lembah datar
        let slope = 0;
        let isTrough = false;
        if (u < 0.15) slope = 1.0;
        else if (u < 0.48) slope = 0.0;
        else if (u < 0.63) slope = -1.0;
        else {
          slope = 0.0;
          isTrough = true;
        }

        // Micro-noise deterministik untuk tekstur cat baja industri
        const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const grain = (n - Math.floor(n) - 0.5) * 0.06;

        const nx = vertical ? slope * strength + grain : grain;
        const ny = vertical ? grain : slope * strength + grain;
        const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));

        const idx = (y * w + x) * 4;
        nImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
        nImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        nImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        nImg.data[idx + 3] = 255;

        // Puncak cat lebih halus (~0,44), lembah sedikit lebih kasar (~0,64) + guratan halus di bagian bawah
        const bottomWear = y > h * 0.82 ? 0.1 : 0;
        const rough = Math.min(1, Math.max(0.28, (isTrough ? 0.64 : 0.44) + bottomWear + grain * 1.4));
        const rv = Math.round(rough * 255);
        rImg.data[idx] = rv;
        rImg.data[idx + 1] = rv;
        rImg.data[idx + 2] = rv;
        rImg.data[idx + 3] = 255;
      }
    }

    nCtx.putImageData(nImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);

    const normalTex = new THREE.CanvasTexture(nCanvas);
    normalTex.colorSpace = THREE.NoColorSpace;
    normalTex.wrapS = THREE.RepeatWrapping;
    normalTex.wrapT = THREE.RepeatWrapping;
    normalTex.anisotropy = 8;

    const roughTex = new THREE.CanvasTexture(rCanvas);
    roughTex.colorSpace = THREE.NoColorSpace;
    roughTex.wrapS = THREE.RepeatWrapping;
    roughTex.wrapT = THREE.RepeatWrapping;
    roughTex.anisotropy = 8;

    return { normalTex, roughTex };
  };

  const side = makeCorrugation(28, 0.65, true);
  const roof = makeCorrugation(22, 0.42, true);

  // Albedo netral (putih-abu) untuk InstancedMesh agar instanceColor memberi warna baja + detail rangka & gelombang
  const makeNeutralAlbedo = (ridges: number, withRails: boolean) => {
    const aw = 512;
    const ah = 256;
    const ac = document.createElement('canvas');
    ac.width = aw;
    ac.height = ah;
    const actx = ac.getContext('2d')!;
    actx.fillStyle = '#f2f4f8';
    actx.fillRect(0, 0, aw, ah);

    const rw = (aw - 28) / ridges;
    for (let i = 0; i < ridges; i++) {
      const rx = 14 + i * rw;
      actx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      actx.fillRect(rx, withRails ? 22 : 12, rw * 0.28, ah - (withRails ? 46 : 24));
      actx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      actx.fillRect(rx + rw * 0.28, withRails ? 22 : 12, rw * 0.24, ah - (withRails ? 46 : 24));
    }

    if (withRails) {
      // Rel struktural atas/bawah & tiang sudut gelap
      actx.fillStyle = 'rgba(15, 23, 42, 0.28)';
      actx.fillRect(0, 0, aw, 20);
      actx.fillRect(0, ah - 22, aw, 22);
      actx.fillRect(0, 0, 16, ah);
      actx.fillRect(aw - 16, 0, 16, ah);
      // 4 sudut corner casting gelap
      actx.fillStyle = 'rgba(10, 14, 22, 0.72)';
      actx.fillRect(0, 0, 18, 18);
      actx.fillRect(aw - 18, 0, 18, 18);
      actx.fillRect(0, ah - 18, 18, 18);
      actx.fillRect(aw - 18, ah - 18, 18, 18);
      // Pita putih halus simulasi stensil BIC di kanan atas
      actx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      actx.fillRect(aw - 110, 38, 74, 10);
      actx.fillRect(aw - 78, 56, 42, 7);
    } else {
      // Bingkai tepi atap kontainer
      actx.strokeStyle = 'rgba(15, 23, 42, 0.34)';
      actx.lineWidth = 18;
      actx.strokeRect(9, 9, aw - 18, ah - 18);
    }

    const tex = new THREE.CanvasTexture(ac);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  };

  cachedPbrMaps = {
    sideNormal: side.normalTex,
    sideRoughness: side.roughTex,
    roofNormal: roof.normalTex,
    roofRoughness: roof.roughTex,
    instancedSideAlbedo: makeNeutralAlbedo(26, true),
    instancedRoofAlbedo: makeNeutralAlbedo(20, false),
  };
  return cachedPbrMaps;
}

/**
 * Tekstur billboard 3D murni (Sprite) untuk label koordinat slot tanpa DOM portal React,
 * sehingga bebas dari race-condition unmount React 19 dan tetap tajam di WebGL.
 */
export function createCalloutBadgeTexture(
  title: string,
  subtitle: string,
  tone: 'accent' | 'danger' | 'safe' | 'neutral' = 'accent',
): THREE.CanvasTexture {
  const w = 768;
  const h = 148;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const palette = {
    accent: { bg: 'rgba(15, 23, 42, 0.92)', border: '#60a5fa', strip: '#3b82f6', title: '#f8fafc', sub: '#bfdbfe' },
    safe: { bg: 'rgba(12, 26, 22, 0.93)', border: '#34d399', strip: '#10b981', title: '#ecfdf5', sub: '#a7f3d0' },
    danger: { bg: 'rgba(38, 13, 18, 0.94)', border: '#f87171', strip: '#ef4444', title: '#fef2f2', sub: '#fecaca' },
    neutral: { bg: 'rgba(15, 23, 42, 0.92)', border: '#94a3b8', strip: '#64748b', title: '#f8fafc', sub: '#cbd5e1' },
  }[tone];

  // Kartu rounded
  const r = 18;
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, r);
  ctx.fillStyle = palette.bg;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  // Strip warna kiri
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, r);
  ctx.clip();
  ctx.fillStyle = palette.strip;
  ctx.fillRect(6, 6, 14, h - 12);
  ctx.restore();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.title;
  ctx.font = '700 34px "Fira Code", monospace';
  ctx.fillText(title, 38, 56, w - 62);

  ctx.fillStyle = palette.sub;
  ctx.font = '500 25px "Fira Sans", sans-serif';
  ctx.fillText(subtitle, 38, 104, w - 62);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export interface StencilOptions {
  containerNumber: string;
  size: number;
  weightTon: number;
  shippingLine?: string | null;
  doctype?: string | null;
  cluster?: Cluster | null;
  kprotoCluster?: number | null;
  dwellHours?: number | null;
  mode: VisualMode;
  overrideBodyColor?: string | null;
}

const bicTagCache = new Map<string, THREE.CanvasTexture>();

/**
 * Tekstur sprite label nomor BIC unik yang ringan & ter-cache (zero DOM portal React 19).
 * Menampilkan nomor BIC ISO, perusahaan/status, dan penanda warna semantik di atas peti kemas 3D.
 */
export function getBicTagSpriteTexture(
  containerNumber: string,
  subLabel: string,
  tone: 'neutral' | 'accent' | 'company' | 'danger' | 'safe' = 'neutral',
): THREE.CanvasTexture {
  const key = `${containerNumber}|${subLabel}|${tone}`;
  const existing = bicTagCache.get(key);
  if (existing) return existing;

  const w = 540;
  const h = 124;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const palette = {
    neutral: { bg: 'rgba(13, 19, 34, 0.93)', border: '#94a3b8', strip: '#94a3b8', title: '#ffffff', sub: '#e2e8f0' },
    accent: { bg: 'rgba(12, 24, 50, 0.96)', border: '#60a5fa', strip: '#3b82f6', title: '#ffffff', sub: '#dbeafe' },
    company: { bg: 'rgba(32, 20, 56, 0.96)', border: '#c084fc', strip: '#a855f7', title: '#ffffff', sub: '#f3e8ff' },
    danger: { bg: 'rgba(54, 14, 22, 0.96)', border: '#f87171', strip: '#ef4444', title: '#ffffff', sub: '#fee2e2' },
    safe: { bg: 'rgba(9, 36, 26, 0.96)', border: '#34d399', strip: '#10b981', title: '#ffffff', sub: '#d1fae5' },
  }[tone];

  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, 18);
  ctx.fillStyle = palette.bg;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, 18);
  ctx.clip();
  ctx.fillStyle = palette.strip;
  ctx.fillRect(6, 6, 16, h - 12);
  ctx.restore();

  const bic = formatBicNumber(containerNumber);
  const bicText = bic.check ? `${bic.owner} ${bic.serial} ${bic.check}` : `${bic.owner}${bic.serial ? ` ${bic.serial}` : ''}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.title;
  ctx.font = '700 42px "Fira Code", monospace';
  ctx.fillText(bicText, 36, 44);

  ctx.fillStyle = palette.sub;
  ctx.font = '600 26px "Fira Sans", sans-serif';
  ctx.fillText(subLabel.slice(0, 32), 36, 90);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;

  if (bicTagCache.size > 320) {
    const oldestKey = bicTagCache.keys().next().value;
    if (oldestKey) {
      bicTagCache.get(oldestKey)?.dispose();
      bicTagCache.delete(oldestKey);
    }
  }
  bicTagCache.set(key, tex);
  return tex;
}

/**
 * Tekstur atap kontainer (+Y) berstensil nomor BIC & kode ISO 668 agar tanda unik peti kemas
 * tetap terbaca jelas dari sudut kamera isometrik maupun top-down.
 */
export function createContainerRoofTexture(opts: StencilOptions): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const livery = resolveLivery(opts.containerNumber, opts.shippingLine);
  const clusterMeta = opts.cluster ? CLUSTER_HEX[opts.cluster] : null;
  const baseColor =
    opts.overrideBodyColor ?? (opts.mode === 'cluster' && clusterMeta ? clusterMeta.body : livery.body);
  const textColor = opts.overrideBodyColor || opts.mode === 'cluster' ? '#f8fafc' : livery.text;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, w, h);

  const ridges = opts.size >= 40 ? 22 : 12;
  const rw = (w - 36) / ridges;
  for (let i = 0; i < ridges; i++) {
    const rx = 18 + i * rw;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.13)';
    ctx.fillRect(rx, 16, rw * 0.24, h - 32);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(rx + rw * 0.24, 16, rw * 0.24, h - 32);
  }

  ctx.strokeStyle = 'rgba(10, 14, 22, 0.42)';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, w - 14, h - 14);

  ctx.fillStyle = 'rgba(10, 15, 26, 0.56)';
  ctx.beginPath();
  ctx.roundRect(26, 62, w - 52, h - 124, 14);
  ctx.fill();

  const bic = formatBicNumber(opts.containerNumber);
  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 44px "Fira Code", monospace';
  ctx.fillText(`${bic.owner} ${bic.serial} ${bic.check}`, w / 2, h * 0.44);

  ctx.font = '600 22px "Fira Sans", sans-serif';
  ctx.globalAlpha = 0.9;
  const isoCode = opts.size >= 40 ? '45G1 · 40FT' : '22G1 · 20FT';
  ctx.fillText(`${livery.name}  ·  ${isoCode}`, w / 2, h * 0.67);
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Tekstur dinding samping dinamis beresolusi tinggi (1024×512) dengan shading gelombang baja halus,
 * rel struktural atas/bawah, kantong forklift (20ft), stensil nomor BIC ISO, serta label klaster ML.
 */
export function createContainerSideTexture(opts: StencilOptions): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const livery = resolveLivery(opts.containerNumber, opts.shippingLine);
  const clusterMeta = opts.cluster ? CLUSTER_HEX[opts.cluster] : null;
  const baseColor =
    opts.overrideBodyColor ?? (opts.mode === 'cluster' && clusterMeta ? clusterMeta.body : livery.body);
  const textColor = opts.overrideBodyColor || opts.mode === 'cluster' ? '#f8fafc' : livery.text;
  const accentColor = opts.overrideBodyColor
    ? '#fef2f2'
    : opts.mode === 'cluster' && clusterMeta
      ? clusterMeta.edge
      : livery.accent;

  // 1. Dasar cat baja
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, w, h);

  // 2. Shading ambient halus pada gelombang baja (memberi kedalaman nyata bahkan di sudut oblique)
  const ridges = opts.size >= 40 ? 34 : 18;
  const ridgeW = (w - 48) / ridges;
  for (let i = 0; i < ridges; i++) {
    const rx = 24 + i * ridgeW;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.fillRect(rx, 46, ridgeW * 0.22, h - 92);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(rx + ridgeW * 0.22, 46, ridgeW * 0.26, h - 92);
  }

  // 3. Rel struktural atas & bawah (top/bottom side rails)
  ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  ctx.fillRect(0, 0, w, 38);
  ctx.fillRect(0, h - 46, w, 46);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.fillRect(0, 38, w, 4);
  ctx.fillRect(0, h - 50, w, 3);

  // Tiang sudut kiri/kanan (corner posts)
  ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.fillRect(0, 0, 26, h);
  ctx.fillRect(w - 26, 0, 26, h);

  // 4. Kantong forklift pada kontainer 20ft (detail fisik khas ISO 20ft)
  if (opts.size < 40) {
    ctx.fillStyle = '#0c1017';
    ctx.fillRect(w * 0.34, h - 38, 66, 26);
    ctx.fillRect(w * 0.59, h - 38, 66, 26);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(w * 0.34, h - 38, 66, 26);
    ctx.strokeRect(w * 0.59, h - 38, 66, 26);
  }

  // 5. Pita identitas operator / klaster di tengah dinding
  ctx.fillStyle = accentColor;
  ctx.globalAlpha = opts.mode === 'cluster' ? 0.22 : 0.85;
  ctx.fillRect(44, h * 0.48, w * 0.36, 10);
  ctx.globalAlpha = 1;

  // Nama Shipping Line (kiri tengah)
  ctx.fillStyle = textColor;
  ctx.font = '700 58px "Fira Sans", "Segoe UI", sans-serif';
  ctx.textBaseline = 'alphabetic';
  const brandTitle = opts.mode === 'cluster' && clusterMeta ? clusterMeta.short : livery.name;
  ctx.fillText(brandTitle, 46, h * 0.44);

  // Sub-label teknis
  ctx.font = '600 22px "Fira Code", monospace';
  ctx.globalAlpha = 0.82;
  ctx.fillText(
    opts.mode === 'cluster'
      ? `${livery.name} · ${opts.size}FT ISO 668`
      : `${opts.size}FT STANDARD DRY · ISO 668`,
    48,
    h * 0.59,
  );
  ctx.globalAlpha = 1;

  // 6. Blok Stensil BIC Code (kanan atas — sesuai penempatan standar ISO 6346)
  const bic = formatBicNumber(opts.containerNumber);
  const isoCode = opts.size >= 40 ? '45G1' : '22G1';
  ctx.textAlign = 'right';
  ctx.fillStyle = textColor;
  ctx.font = '700 40px "Fira Code", monospace';
  ctx.fillText(`${bic.owner} ${bic.serial}`, w - 92, 118);

  // Kotak digit cek (check digit box — ciri autentik kontainer asli!)
  ctx.strokeStyle = textColor;
  ctx.lineWidth = 3;
  ctx.strokeRect(w - 82, 82, 42, 46);
  ctx.textAlign = 'center';
  ctx.font = '700 34px "Fira Code", monospace';
  ctx.fillText(bic.check, w - 61, 116);

  // Kode tipe ukuran ISO di bawah nomor BIC
  ctx.textAlign = 'right';
  ctx.font = '700 32px "Fira Code", monospace';
  ctx.fillText(isoCode, w - 42, 162);

  // Info berat kotor
  ctx.font = '500 20px "Fira Code", monospace';
  ctx.globalAlpha = 0.85;
  ctx.fillText(`MAX GROSS ${Math.round(opts.weightTon * 1000).toLocaleString('en-US')} KG`, w - 42, 204);
  if (opts.doctype) {
    ctx.fillText(`DOC ${opts.doctype}`, w - 42, 234);
  }
  ctx.globalAlpha = 1;

  // 7. Plakat Telemetri ML Dock-Sense (pojok kanan bawah)
  if (opts.cluster || opts.dwellHours != null) {
    const tagW = 290;
    const tagH = 66;
    const tx = w - tagW - 40;
    const ty = h - tagH - 68;
    ctx.fillStyle = 'rgba(13, 18, 28, 0.82)';
    ctx.fillRect(tx, ty, tagW, tagH);
    ctx.strokeStyle = clusterMeta ? clusterMeta.edge : '#93c5fd';
    ctx.lineWidth = 3;
    ctx.strokeRect(tx, ty, tagW, tagH);

    // Strip warna klaster di sisi kiri plakat
    ctx.fillStyle = clusterMeta ? clusterMeta.badge : '#3b82f6';
    ctx.fillRect(tx, ty, 10, tagH);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 22px "Fira Code", monospace';
    const cLabel = opts.kprotoCluster != null ? `C${opts.kprotoCluster}` : clusterMeta ? clusterMeta.short.split(' ')[0] : 'ML';
    const zoneText = opts.cluster === 'FAST' ? 'FAST' : opts.cluster === 'SLOW' ? 'SLOW' : 'MED';
    ctx.fillText(`${cLabel} · ${zoneText}`, tx + 22, ty + 28);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 19px "Fira Code", monospace';
    ctx.fillText(
      opts.dwellHours != null ? `Dwell q50: ${opts.dwellHours.toFixed(1)} jam` : 'Siap diprediksi',
      tx + 22,
      ty + 54,
    );
  }

  // Marka peringatan tinggi (strip kuning/hitam di sudut atas kiri, autentik ISO)
  ctx.fillStyle = '#eab308';
  ctx.fillRect(36, 52, 42, 12);
  ctx.fillStyle = '#111827';
  ctx.fillRect(46, 52, 10, 12);
  ctx.fillRect(64, 52, 10, 12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Tekstur pintu belakang ganda ISO (512×512) dengan celah gasket EPDM, engsel, nomor BIC,
 * dan tabel beban MAX GROSS / TARE / NET.
 */
export function createContainerDoorTexture(opts: StencilOptions): THREE.CanvasTexture {
  const s = 512;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;

  const livery = resolveLivery(opts.containerNumber, opts.shippingLine);
  const clusterMeta = opts.cluster ? CLUSTER_HEX[opts.cluster] : null;
  const baseColor =
    opts.overrideBodyColor ?? (opts.mode === 'cluster' && clusterMeta ? clusterMeta.body : livery.body);
  const textColor = opts.overrideBodyColor || opts.mode === 'cluster' ? '#f8fafc' : livery.text;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, s, s);

  // Rangka pintu luar
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 28;
  ctx.strokeRect(14, 14, s - 28, s - 28);

  // Panel horizontal pintu kiri & kanan
  for (const px of [44, 266]) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    for (let y = 78; y < s - 78; y += 54) {
      ctx.fillRect(px, y, 202, 22);
    }
    ctx.strokeStyle = 'rgba(10, 14, 22, 0.65)';
    ctx.lineWidth = 4;
    ctx.strokeRect(px - 6, 40, 214, s - 80);
  }

  // Gasket karet hitam di garis tengah pertemuan 2 daun pintu
  ctx.fillStyle = '#0f141d';
  ctx.fillRect(s / 2 - 5, 34, 10, s - 68);

  // Stensil BIC & tabel berat di daun pintu kanan (standar ISO)
  const bic = formatBicNumber(opts.containerNumber);
  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.font = '700 22px "Fira Code", monospace';
  ctx.fillText(bic.owner, 282, 96);
  ctx.fillText(`${bic.serial} ${bic.check}`, 282, 124);
  ctx.font = '700 20px "Fira Code", monospace';
  ctx.fillText(opts.size >= 40 ? '45G1' : '22G1', 282, 154);

  // Tabel spesifikasi berat
  const grossKg = Math.round(opts.weightTon * 1000);
  const tareKg = opts.size >= 40 ? 3750 : 2250;
  const netKg = Math.max(0, grossKg - tareKg);
  ctx.font = '600 14px "Fira Code", monospace';
  ctx.globalAlpha = 0.88;
  ctx.fillText(`MAX.GR  ${grossKg} KG`, 282, 212);
  ctx.fillText(`TARE     ${tareKg} KG`, 282, 234);
  ctx.fillText(`NET     ${netKg} KG`, 282, 256);
  ctx.fillText(`CU.CAP  ${opts.size >= 40 ? '67.7' : '33.2'} M3`, 282, 278);
  ctx.globalAlpha = 1;

  // Plakat CSC (daun pintu kiri bawah)
  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(66, 348, 66, 42);
  ctx.fillStyle = '#1f2937';
  ctx.font = '700 11px monospace';
  ctx.fillText('CSC', 85, 373);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Tekstur lantai beton Container Yard prosedural dengan marka slot bay × row,
 * garis kuning keselamatan, jalur truk, dan arah Gate #1.
 */
export function createYardApronTexture(bays: number, rows: number, blockId: string): THREE.CanvasTexture {
  const w = 1536;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Dasar beton pelabuhan gelap (harmonis dengan bg-bg-page #171c26)
  ctx.fillStyle = '#1b2230';
  ctx.fillRect(0, 0, w, h);

  // Tekstur agregat beton + sambungan ekspansi halus
  ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
  for (let i = 0; i < 6500; i++) {
    const gx = ((i * 7919) % w);
    const gy = ((i * 6271) % h);
    ctx.fillRect(gx, gy, 2, 2);
  }

  // Sambungan papan beton (expansion joints)
  ctx.strokeStyle = 'rgba(10, 14, 22, 0.45)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= w; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Hitung margin tepat mengikuti rasio dimensi fisik YardApronSlab (marginX = 7m, marginZ = 5m)
  // agar setiap siku kuning slot sejajar presisi di bawah 4 sudut kontainer 3D.
  const gridMetersX = bays * ISO_668.BAY_PITCH;
  const gridMetersZ = rows * ISO_668.ROW_PITCH;
  const slabMetersW = gridMetersX + 14;
  const slabMetersD = gridMetersZ + 10;

  const padX = (7 / slabMetersW) * w;
  const padY = (5 / slabMetersD) * h;
  const gridW = w - padX * 2;
  const gridH = h - padY * 2;

  // Garis tepi jalur truk (kuning keselamatan)
  ctx.strokeStyle = 'rgba(234, 179, 8, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(padX - 10, padY - 10, gridW + 20, gridH + 20);

  // Marka jalur truk atas (TRUCK LANE)
  ctx.fillStyle = 'rgba(226, 232, 240, 0.28)';
  ctx.font = '700 22px "Fira Code", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`←  TRUCK ACCESS LANE · BLOK ${blockId} · ARAH GATE #1  ←`, w / 2, padY * 0.46);

  // Marka slot per bay × row sesuai footprint eksak ISO 668 (40ft = 12,192m, width = 2,438m)
  const cellW = gridW / Math.max(1, bays);
  const cellH = gridH / Math.max(1, rows);
  const padInsetX = ((ISO_668.BAY_PITCH - ISO_668.FT40.length) / 2 / ISO_668.BAY_PITCH) * cellW;
  const padInsetY = ((ISO_668.ROW_PITCH - ISO_668.FT40.width) / 2 / ISO_668.ROW_PITCH) * cellH;

  for (let r = 0; r < rows; r++) {
    for (let b = 0; b < bays; b++) {
      const cx = padX + b * cellW;
      const cy = padY + r * cellH;

      const x1 = cx + padInsetX;
      const y1 = cy + padInsetY;
      const x2 = cx + cellW - padInsetX;
      const y2 = cy + cellH - padInsetY;

      // Isi permukaan pad slot sedikit lebih gelap
      ctx.fillStyle = 'rgba(13, 18, 28, 0.56)';
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);

      // Siku kuning di 4 sudut footprint kontainer 40ft
      const arm = Math.min(18, (x2 - x1) * 0.14, (y2 - y1) * 0.25);
      ctx.strokeStyle = 'rgba(234, 179, 8, 0.78)';
      ctx.lineWidth = 3;

      ctx.beginPath();
      // Kiri atas
      ctx.moveTo(x1, y1 + arm); ctx.lineTo(x1, y1); ctx.lineTo(x1 + arm, y1);
      // Kanan atas
      ctx.moveTo(x2 - arm, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + arm);
      // Kiri bawah
      ctx.moveTo(x1, y2 - arm); ctx.lineTo(x1, y2); ctx.lineTo(x1 + arm, y2);
      // Kanan bawah
      ctx.moveTo(x2 - arm, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - arm);
      ctx.stroke();

      // Garis putus-putus tengah bay (penanda tepat batas 20ft)
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo((x1 + x2) / 2, y1 + 3);
      ctx.lineTo((x1 + x2) / 2, y2 - 3);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Nomor Bay di sisi bawah
  ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
  ctx.font = `700 ${bays > 12 ? 15 : 22}px "Fira Code", monospace`;
  ctx.textAlign = 'center';
  for (let b = 0; b < bays; b++) {
    if (bays > 16 && b % 2 === 1) continue;
    ctx.fillText(`B${b + 1}`, padX + (b + 0.5) * cellW, h - padY * 0.52);
  }

  // Nomor Row di sisi kiri (arah gerbang)
  ctx.textAlign = 'right';
  ctx.font = `700 ${rows > 6 ? 16 : 22}px "Fira Code", monospace`;
  for (let r = 0; r < rows; r++) {
    ctx.fillText(`R${r + 1}`, padX - 30, padY + (r + 0.5) * cellH);
  }

  // Garis hijau/kuning pintu masuk di sisi kiri (Gate Side)
  ctx.fillStyle = 'rgba(52, 211, 153, 0.55)';
  ctx.fillRect(14, padY, 10, gridH);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Tekstur apron 3 zona (Blok I Cepat / Blok L Sedang / Blok P Lambat) khusus panggung perbandingan
 * SEBELUM (Manual FIFO) vs SESUDAH (Optimasi Dock-Sense).
 */
export function createComparisonApronTexture(
  bays: number,
  rows: number,
  fastBayEnd: number,
  mediumBayEnd: number,
): THREE.CanvasTexture {
  const w = 2048;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#19202e';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(10, 14, 22, 0.42)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= w; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  const gridMetersX = bays * ISO_668.BAY_PITCH;
  const gridMetersZ = rows * ISO_668.ROW_PITCH;
  const slabMetersW = gridMetersX + 14;
  const slabMetersD = gridMetersZ + 10;

  const padX = (7 / slabMetersW) * w;
  const padY = (5 / slabMetersD) * h;
  const gridW = w - padX * 2;
  const gridH = h - padY * 2;
  const cellW = gridW / Math.max(1, bays);
  const cellH = gridH / Math.max(1, rows);

  const zones = [
    {
      start: 0,
      end: fastBayEnd,
      fill: 'rgba(16, 185, 129, 0.18)',
      stroke: 'rgba(52, 211, 153, 0.88)',
      label: 'BLOK I · CEPAT (GATE)',
    },
    {
      start: fastBayEnd,
      end: mediumBayEnd,
      fill: 'rgba(59, 130, 246, 0.18)',
      stroke: 'rgba(96, 165, 250, 0.88)',
      label: 'BLOK L · SEDANG',
    },
    {
      start: mediumBayEnd,
      end: bays,
      fill: 'rgba(168, 85, 247, 0.18)',
      stroke: 'rgba(192, 132, 252, 0.88)',
      label: 'BLOK P · LAMBAT',
    },
  ];

  for (const z of zones) {
    if (z.end <= z.start) continue;
    const zx = padX + z.start * cellW;
    const zw = (z.end - z.start) * cellW;
    ctx.fillStyle = z.fill;
    ctx.fillRect(zx + 4, padY - 14, zw - 8, gridH + 28);
    ctx.strokeStyle = z.stroke;
    ctx.lineWidth = 7;
    ctx.strokeRect(zx + 4, padY - 14, zw - 8, gridH + 28);

    // Pita judul zona di sisi belakang dan sisi depan apron agar langsung terbaca dari kamera isometrik
    ctx.fillStyle = z.stroke;
    ctx.font = '700 30px "Fira Code", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(z.label, zx + zw / 2, padY - 52);
    ctx.fillText(z.label, zx + zw / 2, h - padY * 0.22);
  }

  ctx.fillStyle = 'rgba(226, 232, 240, 0.48)';
  ctx.font = '700 22px "Fira Code", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('←   TRUCK ACCESS LANE · ARAH GATE #1 (KELUAR TRUK LEBIH CEPAT DI BLOK I)   ←', w / 2, padY * 0.22);

  const padInsetX = ((ISO_668.BAY_PITCH - ISO_668.FT40.length) / 2 / ISO_668.BAY_PITCH) * cellW;
  const padInsetY = ((ISO_668.ROW_PITCH - ISO_668.FT40.width) / 2 / ISO_668.ROW_PITCH) * cellH;

  for (let r = 0; r < rows; r++) {
    for (let b = 0; b < bays; b++) {
      const cx = padX + b * cellW;
      const cy = padY + r * cellH;
      const x1 = cx + padInsetX;
      const y1 = cy + padInsetY;
      const x2 = cx + cellW - padInsetX;
      const y2 = cy + cellH - padInsetY;

      ctx.fillStyle = 'rgba(13, 18, 28, 0.52)';
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);

      const arm = Math.min(18, (x2 - x1) * 0.14, (y2 - y1) * 0.24);
      ctx.strokeStyle = 'rgba(234, 179, 8, 0.72)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x1, y1 + arm); ctx.lineTo(x1, y1); ctx.lineTo(x1 + arm, y1);
      ctx.moveTo(x2 - arm, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + arm);
      ctx.moveTo(x1, y2 - arm); ctx.lineTo(x1, y2); ctx.lineTo(x1 + arm, y2);
      ctx.moveTo(x2 - arm, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - arm);
      ctx.stroke();
    }
  }

  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.font = '700 24px "Fira Code", monospace';
  ctx.textAlign = 'center';
  for (let b = 0; b < bays; b++) {
    ctx.fillText(`BAY ${b + 1}`, padX + (b + 0.5) * cellW, h - padY * 0.66);
  }

  ctx.textAlign = 'right';
  for (let r = 0; r < rows; r++) {
    ctx.fillText(`R${r + 1}`, padX - 28, padY + (r + 0.5) * cellH);
  }

  ctx.fillStyle = 'rgba(52, 211, 153, 0.7)';
  ctx.fillRect(14, padY, 12, gridH);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
