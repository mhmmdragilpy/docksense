import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { CLUSTERS, downloadCsv, resolveCompanyName, type Cluster, type ContainerRow } from '../lib/api';
import { day, fmt1 } from '../lib/format';
import { Badge, Button, CLUSTER_BADGE, EmptyState, ErrorState, FIELD_CLASS, TableSkeleton } from './ui';

const COLUMNS = [
  { key: 'containerNumber', label: 'Kontainer' },
  { key: 'shippingLine', label: 'Perusahaan' },
  { key: 'size', label: 'Ukuran (ft)' },
  { key: 'predictedCluster', label: 'Klaster' },
  { key: 'predictedDwellHours', label: 'Median (jam)' },
  { key: 'ciLowHours', label: 'Batas bawah 90% (jam)' },
  { key: 'ciHighHours', label: 'Batas atas 90% (jam)' },
  { key: 'riskLevel', label: 'Risiko' },
  { key: 'assignedBlockId', label: 'Blok' },
  { key: 'bay', label: 'Bay' },
  { key: 'row', label: 'Row' },
  { key: 'tier', label: 'Tier' },
  { key: 'origin', label: 'Asal data' },
];

const RISK_TONE = { LOW: 'safe', MEDIUM: 'warn', HIGH: 'danger' } as const;

export function RecommendationTable({ rows, isLoading, error, onRetry, selectedId, onSelect, page, onPage, selectable, selected, onSelectedChange }: {
  rows: ContainerRow[];
  isLoading: boolean;
  error: Error | null;
  onRetry: () => void;
  selectedId?: string | null;
  onSelect?: (c: ContainerRow) => void;
  /** total + offset dari API (server-side paging). */
  page?: { total: number; offset: number; limit: number };
  onPage?: (offset: number) => void;
  selectable?: boolean;
  selected?: Set<string>;
  onSelectedChange?: (s: Set<string>) => void;
}) {
  const [cluster, setCluster] = useState<Cluster | ''>('');
  const [q, setQ] = useState('');

  const shown = useMemo(
    () =>
      rows.filter((r) => {
        if (cluster && r.predictedCluster !== cluster) return false;
        if (!q) return true;
        const needle = q.toUpperCase();
        const code = (r.shippingLine ?? r.containerNumber.slice(0, 4)).toUpperCase();
        const coName = resolveCompanyName(code, r.containerNumber).toUpperCase();
        return r.containerNumber.toUpperCase().includes(needle) || code.includes(needle) || coName.includes(needle);
      }),
    [rows, cluster, q],
  );

  const sel = selected ?? new Set<string>();
  const toggle = (id: string) => {
    const next = new Set(sel);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectedChange?.(next);
  };
  const pageIds = shown.map((r) => r.id);
  const allPagePicked = pageIds.length > 0 && pageIds.every((id) => sel.has(id));
  const sorted = useMemo(() => [...shown].sort((a, b) => (b.predictedDwellHours ?? 0) - (a.predictedDwellHours ?? 0)), [shown]);
  /** Label bar = nilai terpanjang di halaman ini; panjang batang = nilai/terpanjang. */
  const maxHours = sorted[0]?.predictedDwellHours ?? 0;
  const filtered = Boolean(cluster || q);

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-text-secondary">
          <Search className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">Cari nomor kontainer</span>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari BIC / perusahaan…"
            className={`${FIELD_CLASS} w-48 font-mono placeholder:font-sans`}
          />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-text-secondary">
          Klaster
          <select value={cluster} onChange={(e) => setCluster(e.target.value as Cluster | '')} className={FIELD_CLASS}>
            <option value="">Semua</option>
            {CLUSTERS.map((c) => (
              <option key={c} value={c}>{CLUSTER_BADGE[c].label}</option>
            ))}
          </select>
        </label>
        {filtered && (
          <Button onClick={() => { setQ(''); setCluster(''); }}>Hapus filter</Button>
        )}
        <span role="status" className="text-xs text-text-secondary">
          {page ? `${page.offset + 1}–${page.offset + rows.length} dari ${page.total}` : `${shown.length} dari ${rows.length}`} kontainer
        </span>
        {selectable && (
          <span className={`text-xs ${sel.size > 0 ? 'font-semibold text-accent-text' : 'text-text-muted'}`}>
            {sel.size} dipilih
          </span>
        )}
        <Button
          className="ml-auto"
          onClick={() => downloadCsv(`rekomendasi-${day()}.csv`, COLUMNS, shown as unknown as Array<Record<string, unknown>>)}
          aria-label="Ekspor rekomendasi penempatan ke CSV"
          disabled={shown.length === 0}
        >
          <Download className="h-3.5 w-3.5" aria-hidden /> Ekspor CSV
        </Button>
      </div>

      {isLoading ? (
        <TableSkeleton rows={6} />
      ) : error ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : shown.length === 0 ? (
        filtered ? (
          <EmptyState title={`Tidak ada kontainer untuk filter ini`}>
            {q ? `Tidak ada hasil untuk "${q}". ` : ''}Hapus filter untuk melihat semua {rows.length} kontainer di halaman ini.
          </EmptyState>
        ) : (
          <EmptyState title="Belum ada kontainer di yard">Masukkan manifest kedatangan dari Dashboard untuk mengisi yard.</EmptyState>
        )
      ) : (
        <>
          {/* Layar sempit: kartu, bukan tabel 12 kolom. */}
          <ul className="space-y-2 md:hidden">
            {sorted.map((r) => {
              const c = r.predictedCluster ? CLUSTER_BADGE[r.predictedCluster] : null;
              return (
                <li key={r.id}>
                  <button
                    onClick={() => onSelect?.(r)}
                    aria-pressed={selectable ? sel.has(r.id) : undefined}
                    className={`w-full rounded-lg border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      selectedId === r.id ? 'border-accent-border bg-bg-raised' : 'border-border-subtle bg-bg-surface'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-text-primary">{r.containerNumber}</span>
                      <span className="tabular text-sm font-semibold text-text-primary">{fmt1(r.predictedDwellHours)} jam</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {c && <Badge tone={c.tone}>{c.label}</Badge>}
                      {r.riskLevel && (
                        <Badge tone={RISK_TONE[r.riskLevel]}>
                          {r.riskLevel === 'LOW' ? 'Risiko rendah' : r.riskLevel === 'MEDIUM' ? 'Risiko sedang' : 'Risiko tinggi'}
                        </Badge>
                      )}
                      {r.origin === 'SIMULASI' && <Badge tone="warn">SIMULASI</Badge>}
                      <span className="text-xs text-text-secondary">
                        Blok {r.assignedBlockId ?? '—'} · {r.size} ft · interval {fmt1(r.ciLowHours)}–{fmt1(r.ciHighHours)} jam
                      </span>
                    </div>
                    {selectable && (
                      <label className="mt-2 flex items-center gap-2 text-xs text-text-secondary" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} className="h-4 w-4 accent-accent-solid" />
                        Pilih kontainer ini
                      </label>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="hidden overflow-auto rounded-lg border border-border-subtle md:block">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">Rekomendasi penempatan, diurutkan dari waktu tinggal terpanjang</caption>
              <thead className="sticky top-0 bg-bg-raised text-text-secondary">
                <tr>
                  {selectable && (
                    <th scope="col" className="p-2 font-medium">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua baris di halaman ini"
                        checked={allPagePicked}
                        onChange={() => {
                          const next = new Set(sel);
                          for (const id of pageIds) {
                            if (allPagePicked) next.delete(id);
                            else next.add(id);
                          }
                          onSelectedChange?.(next);
                        }}
                        className="h-4 w-4 accent-accent-solid"
                      />
                    </th>
                  )}
                  <th scope="col" className="p-2 font-medium">Kontainer &amp; Perusahaan</th>
                  <th scope="col" className="p-2 text-right font-medium">Median (jam)</th>
                  <th scope="col" className="p-2 font-medium">Klaster</th>
                  <th scope="col" className="p-2 text-right font-medium">Interval 90%</th>
                  <th scope="col" className="p-2 font-medium">Blok & slot</th>
                  <th scope="col" className="p-2 font-medium">Tanda</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => {
                  const c = r.predictedCluster ? CLUSTER_BADGE[r.predictedCluster] : null;
                  return (
                      <tr
                        key={r.id}
                        onClick={() => onSelect?.(r)}
                        className={`border-t border-border-subtle ${onSelect ? 'cursor-pointer hover:bg-bg-hover' : ''} ${selectedId === r.id ? 'bg-accent-subtle/60' : ''}`}
                      >
                      {selectable && (
                        <td className="p-2" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Pilih kontainer ${r.containerNumber}`}
                            checked={sel.has(r.id)}
                            onChange={() => toggle(r.id)}
                            className="h-4 w-4 accent-accent-solid"
                          />
                        </td>
                      )}
                      <th scope="row" className="p-2 text-left text-xs font-normal text-text-primary">
                        <span className="font-mono font-semibold">{r.containerNumber}</span>
                        <span className="block text-[11px] text-text-secondary">
                          {resolveCompanyName(r.shippingLine, r.containerNumber)} ({(r.shippingLine ?? r.containerNumber.slice(0, 4)).toUpperCase()})
                        </span>
                      </th>
                      <td className="p-2 text-right">
                        <span className="tabular font-semibold text-text-primary">{fmt1(r.predictedDwellHours)}</span>
                        <span
                          aria-hidden
                          className="ml-2 inline-block h-1.5 rounded bg-accent-solid/70 align-middle"
                          style={{ width: `${maxHours ? Math.max(4, ((r.predictedDwellHours ?? 0) / maxHours) * 48) : 0}px` }}
                        />
                      </td>
                      <td className="p-2">{c ? <Badge tone={c.tone}>{c.label}</Badge> : '–'}</td>
                      <td className="tabular p-2 text-right text-text-secondary">
                        {fmt1(r.ciLowHours)} – {fmt1(r.ciHighHours)}
                      </td>
                      <td className="p-2 text-text-primary">
                        {r.assignedBlockId ?? '—'}
                        <span className="block text-text-secondary">
                          {r.bay != null ? `B${r.bay} · R${r.row} · T${r.tier ?? '–'}` : 'tanpa slot'}
                        </span>
                      </td>
                      <td className="p-2">
                        <span className="flex flex-wrap gap-1">
                          {r.riskLevel && <Badge tone={RISK_TONE[r.riskLevel]}>{r.riskLevel === 'LOW' ? 'Risiko rendah' : r.riskLevel === 'MEDIUM' ? 'Risiko sedang' : 'Risiko tinggi'}</Badge>}
                          {r.origin === 'SIMULASI' && <Badge tone="warn">SIMULASI</Badge>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {page && onPage && page.total > page.limit && (
        <nav aria-label="Navigasi halaman kontainer" className="mt-3 flex items-center justify-end gap-2 text-xs text-text-secondary">
          <Button disabled={page.offset === 0} onClick={() => onPage(Math.max(0, page.offset - page.limit))}>Sebelumnya</Button>
          <span>Halaman {Math.floor(page.offset / page.limit) + 1} dari {Math.ceil(page.total / page.limit)}</span>
          <Button disabled={page.offset + page.limit >= page.total} onClick={() => onPage(page.offset + page.limit)}>Berikutnya</Button>
        </nav>
      )}
    </>
  );
}
