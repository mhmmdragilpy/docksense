import { useState } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { type BlockProjection } from '../lib/api';
import { useProjection } from '../lib/hooks';
import { fmt1, fmtTime, pct } from '../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, FIELD_CLASS, TableSkeleton } from './ui';

const SEVERITY_LABEL: Record<BlockProjection['status'], string> = {
  NORMAL: 'Aman',
  WARNING: 'Waspada',
  CRITICAL: 'Kritis',
  OVERFLOW: 'Overflow',
};

const SEVERITY_TONE: Record<BlockProjection['status'], 'safe' | 'warn' | 'danger'> = {
  NORMAL: 'safe',
  WARNING: 'warn',
  CRITICAL: 'danger',
  OVERFLOW: 'danger',
};

export function ProjectionCard() {
  const [horizon, setHorizon] = useState(6);
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);
  const projection = useProjection(horizon);

  const refresh = async () => {
    const r = await projection.refetch();
    if (r.isSuccess) setRefreshedAt(fmtTime(new Date()));
  };

  const rows = projection.data?.data ?? [];

  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          Proyeksi okupansi {horizon} jam ke depan (Reaktif + Gelombang Masuk)
          <Badge tone="accent">Selaras ews_v3.py</Badge>
        </span>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-text-secondary" htmlFor="projection-horizon">
            Horizon
            <select
              id="projection-horizon"
              value={horizon}
              onChange={(e) => setHorizon(Number(e.target.value))}
              className={FIELD_CLASS}
            >
              {[3, 6, 12, 24, 48].map((h) => (
                <option key={h} value={h}>{h} jam</option>
              ))}
            </select>
          </label>
          <Button onClick={() => void refresh()} disabled={projection.isFetching}>
            {projection.isFetching ? 'Memperbarui…' : 'Hitung ulang proyeksi'}
          </Button>
        </div>
      }
    >
      <p role="status" className={`mb-3 rounded-md border p-2 text-xs ${refreshedAt ? 'border-border-default bg-bg-raised text-text-primary' : 'sr-only'}`}>
        {refreshedAt ? `Proyeksi diperbarui pukul ${refreshedAt}.` : ''}
      </p>
      <p className="mb-3 max-w-prose text-xs leading-relaxed text-text-secondary">
        Menghitung proyeksi blok dari kontainer fisik tertumpuk (<code className="font-mono">STACKED</code>) dikurangi
        peluang keluar kuantil LightGBM (<code className="font-mono">q25/q50/q90</code>), lalu ditambah gelombang masuk
        nyata (<code className="font-mono">PRE_ARRIVAL</code> &amp; <code className="font-mono">QUEUED</code>). Bila
        proyeksi naik melewati ambang, EWS proyektif langsung aktif.
      </p>
      {projection.isLoading ? (
        <TableSkeleton rows={4} />
      ) : projection.isError ? (
        <ErrorState error={projection.error as Error} onRetry={() => void projection.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="Belum ada data proyeksi">Tambahkan blok yard terlebih dahulu.</EmptyState>
      ) : (
        <div className="max-h-80 overflow-auto rounded-lg border border-border-subtle">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Perkiraan okupansi tiap blok {horizon} jam ke depan</caption>
            <thead className="sticky top-0 bg-bg-raised text-text-secondary">
              <tr>
                {['Blok', 'Fisik Sekarang', 'Gelombang Masuk', `Proyeksi +${horizon}j`, 'Status', 'Catatan'].map((h) => (
                  <th key={h} scope="col" className="p-2 font-medium whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.blockId} className="border-t border-border-subtle hover:bg-bg-hover">
                  <th scope="row" className="p-2 text-left font-normal text-text-primary">
                    Blok {r.blockId}
                    <span className="block font-mono text-[10px] text-text-secondary">Cap {r.capacityTeu} TEU</span>
                  </th>
                  <td className="tabular p-2 text-text-primary">
                    {pct(r.currentRatio)}
                    <span className="block font-mono text-[10px] text-text-secondary">{r.currentTeu} TEU</span>
                  </td>
                  <td className="tabular p-2 text-text-primary">
                    {(r.incomingTeu ?? 0) > 0 ? (
                      <span className="font-mono text-warn-text">
                        +{fmt1(r.incomingTeu)} TEU ({r.incomingContainers ?? 0} unit)
                      </span>
                    ) : (
                      <span className="text-text-secondary">0 TEU</span>
                    )}
                  </td>
                  <td className="p-2 text-text-primary">
                    <span className="tabular inline-flex items-center gap-1 font-mono font-semibold">
                      {r.rising ? (
                        <TrendingUp className="h-3.5 w-3.5 text-danger-text" aria-label="Naik" />
                      ) : (
                        <TrendingDown className="h-3.5 w-3.5 text-text-secondary" aria-label="Stabil/turun" />
                      )}
                      {pct(r.projectedRatio)}
                    </span>
                  </td>
                  <td className="p-2"><Badge tone={SEVERITY_TONE[r.status]}>{SEVERITY_LABEL[r.status]}</Badge></td>
                  <td className="p-2 text-text-secondary">
                    {(r.queuedContainers ?? 0) > 0 ? (
                      <span className="font-medium text-danger-text">
                        {r.queuedContainers} unit ({r.queuedTeu} TEU) di Daftar Antrean Overflow
                      </span>
                    ) : r.rising ? (
                      <span className="text-warn-text">
                        Naik karena gelombang masuk (+{fmt1(r.incomingTeu)} TEU, keluar ±{fmt1(r.expectedDepartures)} TEU)
                      </span>
                    ) : r.unpredictedContainers > 0 ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Badge tone="warn">Tanpa prediksi</Badge> {r.unpredictedContainers} kontainer
                      </span>
                    ) : r.currentRatio >= r.warningThresholdRatio ? (
                      <span>Sudah di atas ambang — ditangani reaktif</span>
                    ) : r.expectedDepartures > 0 ? (
                      <span className="tabular">±{fmt1(r.expectedDepartures)} TEU diperkirakan keluar</span>
                    ) : (
                      <span>Stabil — belum ada gelombang masuk baru</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
