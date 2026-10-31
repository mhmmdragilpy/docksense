import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { CLUSTERS, downloadCsv, type Cluster, type ContainerRow } from '../lib/api';
import { Badge, Button, EmptyState, ErrorState, Loading, fmt1 } from './ui';

const COLUMNS = [
  { key: 'containerNumber', label: 'Kontainer' },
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

const clusterTone = (c: Cluster | null) => (c === 'FAST' ? 'green' : c === 'SLOW' ? 'purple' : 'blue') as 'green' | 'purple' | 'blue';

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
      rows.filter(
        (r) =>
          (!cluster || r.predictedCluster === cluster) &&
          (!q || r.containerNumber.toUpperCase().includes(q.toUpperCase())),
      ),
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

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-slate-300">
          <Search className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">Cari nomor kontainer</span>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nomor kontainer"
            className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs text-slate-100 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-slate-300">
          Klaster
          <select
            value={cluster}
            onChange={(e) => setCluster(e.target.value as Cluster | '')}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <option value="">Semua</option>
            {CLUSTERS.map((c) => (
              <option key={c} value={c}>{c === 'FAST' ? 'Cepat' : c === 'SLOW' ? 'Lambat' : 'Sedang'} ({c})</option>
            ))}
          </select>
        </label>
        <span className="text-[11px] text-slate-400">
          {page ? `${page.offset + 1}–${page.offset + rows.length} dari ${page.total}` : `${shown.length} dari ${rows.length}`} kontainer
        </span>
        {selectable && (
          <span className="text-[11px] font-semibold text-amber-200">{sel.size} dipilih</span>
        )}
        <Button
          className="ml-auto"
          onClick={() => downloadCsv(`rekomendasi-${new Date().toISOString().slice(0, 10)}.csv`, COLUMNS, shown as unknown as Array<Record<string, unknown>>)}
          aria-label="Ekspor rekomendasi penempatan ke CSV"
        >
          <Download className="h-3.5 w-3.5" aria-hidden /> Ekspor CSV
        </Button>
      </div>

      {isLoading ? (
        <Loading label="Memuat daftar kontainer…" />
      ) : error ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : shown.length === 0 ? (
        <EmptyState>Tidak ada kontainer yang cocok. Unggah manifest untuk mengisi yard.</EmptyState>
      ) : (
        <div className="max-h-[28rem] overflow-auto rounded-lg border border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-900 text-slate-300">
              <tr>
                {selectable && (
                  <th scope="col" className="p-2 font-semibold">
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
                      className="h-3.5 w-3.5 accent-blue-500"
                    />
                  </th>
                )}
                {COLUMNS.filter((c) => c.key !== 'bay' && c.key !== 'row' && c.key !== 'tier').map((c) => (
                  <th key={c.key} scope="col" className="p-2 font-semibold">{c.label}</th>
                ))}
                <th scope="col" className="p-2 font-semibold">Slot</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => onSelect?.(r)}
                  className={`border-t border-slate-800/70 ${onSelect ? 'cursor-pointer hover:bg-slate-800/60' : ''} ${selectedId === r.id ? 'bg-slate-800/80' : ''}`}
                >
                  {selectable && (
                    <td className="p-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Pilih kontainer ${r.containerNumber}`}
                        checked={sel.has(r.id)}
                        onChange={() => toggle(r.id)}
                        className="h-3.5 w-3.5 accent-blue-500"
                      />
                    </td>
                  )}
                  <th scope="row" className="p-2 text-left font-mono text-[11px] font-normal text-slate-200">{r.containerNumber}</th>
                  <td className="p-2 text-slate-300">{r.size} ft</td>
                  <td className="p-2"><Badge tone={clusterTone(r.predictedCluster)}>{r.predictedCluster ?? '–'}</Badge></td>
                  <td className="p-2 text-slate-100">{fmt1(r.predictedDwellHours)} h</td>
                  <td className="p-2 text-slate-300">{fmt1(r.ciLowHours)}</td>
                  <td className="p-2 text-slate-300">{fmt1(r.ciHighHours)}</td>
                  <td className="p-2 text-slate-300">{r.riskLevel ?? '–'}</td>
                  <td className="p-2 text-slate-100">{r.assignedBlockId ?? '—'}</td>
                  <td className="p-2"><Badge tone={r.origin === 'SIMULASI' ? 'amber' : 'slate'}>{r.origin}</Badge></td>
                  <td className="p-2 text-slate-300">
                    {r.bay != null && r.row != null ? `B${r.bay}·R${r.row}·T${r.tier ?? '–'}` : '–'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {page && onPage && page.total > page.limit && (
        <nav aria-label="Navigasi halaman kontainer" className="mt-3 flex items-center justify-end gap-2 text-[11px] text-slate-300">
          <Button disabled={page.offset === 0} onClick={() => onPage(Math.max(0, page.offset - page.limit))}>Sebelumnya</Button>
          <span>
            Halaman {Math.floor(page.offset / page.limit) + 1} dari {Math.ceil(page.total / page.limit)}
          </span>
          <Button disabled={page.offset + page.limit >= page.total} onClick={() => onPage(page.offset + page.limit)}>Berikutnya</Button>
        </nav>
      )}
    </>
  );
}
