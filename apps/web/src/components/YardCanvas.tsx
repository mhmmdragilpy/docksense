import { useMemo, useRef, useState } from 'react';
import type { Cluster, ContainerRow } from '../lib/types';

/* Token @theme (index.css) — bukan hex lokal, supaya satu sumber warna. */
export const CLUSTER_STYLE: Record<Cluster, { fill: string; stroke: string; label: string }> = {
  FAST: { fill: 'var(--color-green-400)', stroke: 'var(--color-green-300)', label: 'Cepat' },
  MEDIUM: { fill: 'var(--color-blue-500)', stroke: 'var(--color-blue-300)', label: 'Sedang' },
  SLOW: { fill: 'var(--color-violet-300)', stroke: 'var(--color-violet-300)', label: 'Lambat' },
};

const PX = 26;
const CELL = 22;
const GAP = 3;

/** Hitung bay/row maksimum dari data jika dimensi blok tidak diketahui. */
const extent = (rows: ContainerRow[]) => ({
  bays: Math.max(1, ...rows.map((r) => r.bay ?? 0)),
  rows: Math.max(1, ...rows.map((r) => r.row ?? 0)),
});

/**
 * Yard 2D interaktif. Dimensi (bay × row × tier) berasal dari /api/yard/blocks;
 * klik / Enter / Spasi pada tumpukan membuka panel detail.
 */
export function YardCanvas({ containers, blockId, maxBays, maxRows, maxTiers, selectedId, trackedCompany, onSelect }: {
  containers: ContainerRow[];
  blockId: string;
  maxBays?: number;
  maxRows?: number;
  maxTiers: number;
  selectedId?: string | null;
  trackedCompany?: string | null;
  onSelect: (c: ContainerRow) => void;
}) {
  const cleanCompany = trackedCompany?.trim().toUpperCase() || null;
  const ext = useMemo(() => extent(containers), [containers]);
  const bays = maxBays ?? ext.bays;
  const rowsN = maxRows ?? ext.rows;
  const ref = useRef<SVGSVGElement>(null);
  const [cursor, setCursor] = useState<[number, number]>([0, 0]);

  const stacks = useMemo(() => {
    const m = new Map<string, ContainerRow[]>();
    const add = (c: ContainerRow, bay: number, row: number) => {
      const k = `${bay}:${row}`;
      m.set(k, [...(m.get(k) ?? []), c]);
    };
    // Kontainer tanpa slot (mis. setelah penugasan ulang) tetap ditampilkan: posisi diturunkan
    // dari urutan, bukan dikarang sebagai prediksi.
    let auto = 0;
    for (const c of containers) {
      if (c.bay != null && c.row != null) add(c, c.bay, c.row);
      else add(c, Math.floor(auto / rowsN) + 1, (auto++ % rowsN) + 1);
    }
    for (const [k, list] of m) m.set(k, list.sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0)));
    return m;
  }, [containers, rowsN]);

  // key={blockId} di pemanggil me-remount komponen: kursor kembali ke (0,0) tanpa efek.

  if (containers.length === 0) {
    return (
      <p className="flex h-32 items-center justify-center rounded-lg border border-dashed border-border-default text-xs text-text-secondary">
        Belum ada kontainer berposisi di blok {blockId}. Unggah manifest untuk mengisi.
      </p>
    );
  }

  const width = PX + bays * (CELL + GAP);
  const height = 18 + rowsN * (CELL + GAP);

  const onKey = (e: React.KeyboardEvent) => {
    const [b, r] = cursor;
    const clamp = (v: number, max: number) => Math.max(0, Math.min(max - 1, v));
    const next: Record<string, [number, number]> = {
      ArrowRight: [clamp(b + 1, bays), r],
      ArrowLeft: [clamp(b - 1, bays), r],
      ArrowDown: [b, clamp(r + 1, rowsN)],
      ArrowUp: [b, clamp(r - 1, rowsN)],
    };
    if (next[e.key]) {
      e.preventDefault();
      setCursor(next[e.key]);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const top = stacks.get(`${b + 1}:${r + 1}`);
      if (top?.length) onSelect(top[top.length - 1]);
    }
  };

  return (
    <div className="overflow-x-auto">
      <svg
        ref={ref}
        width={width}
        height={height}
        role="grid"
        aria-label={`Tata letak yard blok ${blockId}: ${bays} bay x ${rowsN} row`}
        tabIndex={0}
        onKeyDown={onKey}
        className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <text x={PX} y={12} className="fill-text-secondary" fontSize={9}>bay (lebar) → · row (tinggi) ↓ · pakai panah lalu Enter</text>
        {Array.from({ length: rowsN }, (_, r) =>
          Array.from({ length: bays }, (_, b) => {
            const list = stacks.get(`${b + 1}:${r + 1}`) ?? [];
            const x = PX + b * (CELL + GAP);
            const y = 18 + r * (CELL + GAP);
            const top = list[list.length - 1];
            const sel = list.some((c) => c.id === selectedId);
            const hasCompany =
              cleanCompany != null &&
              list.some((c) => ((c.shippingLine ?? c.containerNumber.slice(0, 4)).trim().toUpperCase().slice(0, 4)) === cleanCompany);
            const cur = cursor[0] === b && cursor[1] === r;
            const h = CELL / Math.max(1, maxTiers);
            return (
              <g key={`${b}-${r}`} opacity={cleanCompany && list.length > 0 && !hasCompany && !sel ? 0.28 : 1}>
                <rect
                  x={x} y={y} width={CELL} height={CELL} rx={3}
                  fill={list.length ? 'var(--color-bg-raised)' : 'var(--color-bg-page)'}
                  stroke={
                    sel
                      ? 'var(--color-text-primary)'
                      : hasCompany
                        ? 'var(--color-violet-300)'
                        : cur
                          ? 'var(--color-blue-400)'
                          : list.length
                            ? 'var(--color-border-subtle)'
                            : 'var(--color-bg-page)'
                  }
                  strokeWidth={sel || hasCompany || cur ? 1.7 : 0.8}
                />
                {list.slice(0, maxTiers).map((c, t) => {
                  const st = CLUSTER_STYLE[c.predictedCluster ?? 'MEDIUM'];
                  const lineCode = (c.shippingLine ?? c.containerNumber.slice(0, 4)).toUpperCase();
                  return (
                    <rect
                      key={c.id}
                      x={x + 1}
                      y={y + CELL - (t + 1) * h + 1}
                      width={CELL - 2}
                      height={h - 1}
                      rx={1.5}
                      fill={st.fill}
                      fillOpacity={0.75}
                      stroke={st.stroke}
                      strokeWidth={0.5}
                    >
                      <title>{`${c.containerNumber} (${lineCode}) · Tier ${c.tier ?? t + 1} · ${st.label} · ${c.predictedDwellHours?.toFixed(1) ?? '?'} jam (p50)`}</title>
                    </rect>
                  );
                })}
                {list.length > 0 && (
                  <rect
                    x={x} y={y} width={CELL} height={CELL} rx={3}
                    fill="transparent"
                    className="cursor-pointer"
                    role="button"
                    tabIndex={-1}
                    aria-label={`bay ${b + 1} row ${r + 1}, ${list.length} kontainer, teratas ${top!.containerNumber}`}
                    onClick={() => top && onSelect(top)}
                  />
                )}{list.length > 0 && list.length > maxTiers && (
                  <text x={x + CELL - 2} y={y + 8} textAnchor="end" fontSize={8} className="fill-warn-text">{list.length}/{maxTiers}</text>
                )}
              </g>
            );
          }),
        )}
      </svg>
    </div>
  );
}

export function YardLegend() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
      {(['FAST', 'MEDIUM', 'SLOW'] as Cluster[]).map((k) => (
        <span key={k} className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: CLUSTER_STYLE[k].fill, opacity: 0.85 }} aria-hidden />
          {CLUSTER_STYLE[k].label}
        </span>
      ))}
      <span className="text-text-secondary">· tinggi tumpukan = tier (maks dari data blok)</span>
    </div>
  );
}
