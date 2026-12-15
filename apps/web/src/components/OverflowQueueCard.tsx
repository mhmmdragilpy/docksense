import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Download, Play, Search } from 'lucide-react';
import { downloadCsv, type Cluster } from '../lib/api';
import { day, fmt1, fmtDateTime } from '../lib/format';
import { Badge, Button, Card, CLUSTER_BADGE, EmptyState, FIELD_CLASS } from './ui';

export interface UnifiedQueueRow {
  queuePosition: number;
  id: string;
  containerNumber: string;
  shippingLine: string;
  companyName: string;
  size: number;
  teu: number;
  isoCode: string;
  arrivalAt: string | null;
  predictedDwellHours: number | null;
  cluster: Cluster;
  targetBlockOrZone: string;
  reason: string;
}

const PAGE_SIZE = 30;

export function OverflowQueueCard({
  title = 'Daftar Antrean Overflow (Menunggu Slot)',
  subtitle,
  rows,
  totalTeu,
  onDispatch,
  dispatchPending = false,
  dispatchMessage,
  compactWhenEmpty = false,
  exportPrefix = 'antrean-overflow',
}: {
  title?: string;
  subtitle?: string;
  rows: UnifiedQueueRow[];
  totalTeu?: number;
  onDispatch?: () => void;
  dispatchPending?: boolean;
  dispatchMessage?: string | null;
  compactWhenEmpty?: boolean;
  exportPrefix?: string;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);

  const computedTeu = totalTeu ?? rows.reduce((s, r) => s + r.teu, 0);

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.containerNumber.toUpperCase().includes(q) ||
        r.shippingLine.toUpperCase().includes(q) ||
        r.companyName.toUpperCase().includes(q) ||
        r.targetBlockOrZone.toUpperCase().includes(q) ||
        r.reason.toUpperCase().includes(q),
    );
  }, [rows, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  if (rows.length === 0 && compactWhenEmpty) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-safe-border/60 bg-safe-subtle/50 px-3.5 py-2.5 text-xs">
        <span className="flex items-center gap-2 font-medium text-safe-text">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          Daftar Antrean Overflow: 0 kontainer — seluruh manifes tertampung di dalam kapasitas lapangan.
        </span>
        <span className="text-text-secondary">
          Pilih preset kapasitas <strong className="text-text-primary">Over-Capacity (&gt;100%)</strong> untuk menguji pembuktian antrean.
        </span>
      </div>
    );
  }

  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          <AlertTriangle
            className={`h-4 w-4 ${rows.length > 0 ? 'text-danger-text' : 'text-safe-text'}`}
            aria-hidden
          />
          {title}
          <Badge tone={rows.length > 0 ? 'danger' : 'safe'}>
            {rows.length} kontainer · {computedTeu} TEU
          </Badge>
        </span>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {onDispatch && rows.length > 0 && (
            <Button variant="primary" disabled={dispatchPending} onClick={onDispatch}>
              <Play className="h-3.5 w-3.5" aria-hidden />
              {dispatchPending ? 'Memproses slot…' : 'Alokasikan jika slot tersedia'}
            </Button>
          )}
          <Button
            disabled={rows.length === 0}
            onClick={() =>
              downloadCsv(
                `${exportPrefix}-${day()}.csv`,
                [
                  { key: 'queuePosition', label: 'Urutan Antre' },
                  { key: 'containerNumber', label: 'Nomor Unik BIC' },
                  { key: 'shippingLine', label: 'Kode Pelayaran' },
                  { key: 'companyName', label: 'Perusahaan' },
                  { key: 'isoCode', label: 'ISO' },
                  { key: 'teu', label: 'TEU' },
                  { key: 'arrivalAt', label: 'Waktu Kedatangan' },
                  { key: 'predictedDwellHours', label: 'Prediksi Dwell (jam)' },
                  { key: 'cluster', label: 'Klaster' },
                  { key: 'targetBlockOrZone', label: 'Blok/Zona Target' },
                  { key: 'reason', label: 'Alasan Antre' },
                ],
                filtered as unknown as Array<Record<string, unknown>>,
              )
            }
          >
            <Download className="h-3.5 w-3.5" aria-hidden /> Ekspor CSV
          </Button>
        </div>
      }
    >
      {subtitle && <p className="mb-3 text-xs text-text-secondary">{subtitle}</p>}
      {dispatchMessage && (
        <p role="status" className="mb-3 rounded-md border border-border-default bg-bg-raised p-2 text-xs text-text-primary">
          {dispatchMessage}
        </p>
      )}

      {rows.length === 0 ? (
        <EmptyState title="Tidak ada kontainer di antrean overflow">
          Seluruh kontainer aktif saat ini telah memperoleh slot fisik pada blok yard.
        </EmptyState>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-text-secondary">
              <Search className="h-3.5 w-3.5" aria-hidden />
              <span className="sr-only">Cari kontainer dalam antrean overflow</span>
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder="Cari BIC / perusahaan..."
                className={`${FIELD_CLASS} min-h-8 w-56`}
              />
            </label>
            <div className="flex items-center gap-2 text-text-secondary">
              <span className="font-mono">
                Menampilkan {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, filtered.length)} dari{' '}
                {filtered.length}
              </span>
              {totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <Button disabled={safePage === 0} onClick={() => setPage((p) => Math.max(0, p - 1))} className="px-2 py-1">
                    Sebelumnya
                  </Button>
                  <Button
                    disabled={safePage >= totalPages - 1}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    className="px-2 py-1"
                  >
                    Berikutnya
                  </Button>
                </div>
              )}
            </div>
          </div>

          <div className="max-h-72 overflow-auto rounded-lg border border-border-default">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">Daftar kontainer yang masuk antrean overflow karena kapasitas penuh</caption>
              <thead className="sticky top-0 bg-bg-raised text-text-secondary">
                <tr>
                  <th scope="col" className="p-2 font-semibold">Antre #</th>
                  <th scope="col" className="p-2 font-semibold">Nomor Unik BIC</th>
                  <th scope="col" className="p-2 font-semibold">Perusahaan</th>
                  <th scope="col" className="p-2 font-semibold">Waktu Tiba</th>
                  <th scope="col" className="p-2 font-semibold">Ukuran / TEU</th>
                  <th scope="col" className="p-2 font-semibold">Prediksi &amp; Target</th>
                  <th scope="col" className="p-2 font-semibold">Alasan Masuk Antrean</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) => (
                  <tr key={r.id} className="border-t border-border-subtle/70 hover:bg-bg-hover">
                    <td className="px-3 py-2 font-mono font-bold text-danger-text">#{r.queuePosition}</td>
                    <th scope="row" className="px-3 py-2 font-mono font-semibold text-text-primary">
                      {r.containerNumber}
                    </th>
                    <td className="px-3 py-2">
                      <span className="text-text-primary">{r.companyName}</span>
                      <span className="block font-mono text-[11px] text-text-secondary">{r.shippingLine}</span>
                    </td>
                    <td className="px-3 py-2 font-mono whitespace-nowrap text-text-secondary">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" aria-hidden />
                        {r.arrivalAt ? fmtDateTime(r.arrivalAt) : '–'}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-text-primary">
                      {r.size}ft ({r.teu} TEU)
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone={CLUSTER_BADGE[r.cluster].tone}>{CLUSTER_BADGE[r.cluster].label}</Badge>
                        <span className="font-mono text-[11px] text-text-secondary">
                          {r.predictedDwellHours != null ? `${fmt1(r.predictedDwellHours)}j` : '–'} · {r.targetBlockOrZone}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-danger-text">{r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Card>
  );
}
