import { AlertTriangle, CheckCircle2, Package } from 'lucide-react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type ContainerRow } from '../lib/api';
import { useAlerts, useBlocks } from '../lib/hooks';
import { KpiStrip } from '../components/KpiStrip';
import { RecommendationTable } from '../components/RecommendationTable';
import { IngestDialog } from '../components/IngestDialog';
import { ModelCard } from '../components/ModelCard';
import { Badge, Button, Card, EmptyState, ErrorState, Loading } from '../components/ui';

export interface PageProps {
  onOpenContainer: (c: ContainerRow) => void;
  selectedId?: string | null;
}

export function Dashboard({ onOpenContainer, selectedId }: PageProps) {
  const blocks = useBlocks();
  const alerts = useAlerts();
  const [offset, setOffset] = useState(0);
  const containers = useQuery({
    queryKey: ['containers', 'all', offset],
    queryFn: () => api.containers({ offset, limit: 200 }),
  });
  const [ingestOpen, setIngestOpen] = useState(false);
  const [banner, setBanner] = useState<{ msg: string; demo: boolean } | null>(null);

  const rows = containers.data?.data ?? [];
  const total = containers.data?.total ?? 0;
  const demoCount = rows.filter((r) => r.origin === 'SIMULASI').length;
  const topAlerts = (alerts.data ?? []).slice(0, 3);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Ringkasan shift</h1>
          <p className="text-xs text-slate-300">Kondisi yard saat ini dan pekerjaan yang menunggu.</p>
        </div>
        <Button variant="primary" onClick={() => setIngestOpen(true)}>
          <Package className="h-3.5 w-3.5" aria-hidden /> Masukkan manifest kedatangan
        </Button>
      </div>

      {banner && (
        <p
          role="status"
          className={`flex flex-wrap items-center gap-2 rounded-lg border p-3 text-xs ${
            banner.demo ? 'border-amber-700 bg-amber-950/50 text-amber-200' : 'border-blue-700 bg-blue-950/50 text-blue-200'
          }`}
        >
          {banner.demo && <Badge tone="amber">SIMULASI</Badge>}
          {banner.msg}
        </p>
      )}

      {blocks.isError && <ErrorState error={blocks.error as Error} onRetry={() => void blocks.refetch()} />}
      {blocks.isLoading ? <Loading label="Memuat status yard…" /> : <KpiStrip blocks={blocks.data ?? []} totalContainers={total} rows={rows} alertCount={(alerts.data ?? []).length} />}

      <Card
        title={<><AlertTriangle className="mr-2 inline h-4 w-4 text-red-400" aria-hidden />Perlu perhatian</>}
        actions={<a href="#/alerts" className="text-xs font-semibold text-blue-300 hover:underline">Buka semua peringatan →</a>}
      >
        {alerts.isError ? (
          <ErrorState error={alerts.error as Error} onRetry={() => void alerts.refetch()} />
        ) : topAlerts.length === 0 ? (
          <p className="flex items-center gap-2 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4" aria-hidden /> Semua blok dalam batas aman.
          </p>
        ) : (
          <ul className="space-y-2">
            {topAlerts.map((a) => (
              <li key={a.id} className="flex items-center gap-2 rounded-lg border border-red-800/60 bg-red-950/40 p-2 text-xs text-slate-100">
                <Badge tone={a.severity === 'CRITICAL' ? 'red' : 'amber'}>{a.severity}</Badge>
                {a.message}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {demoCount > 0 && (
        <p className="flex items-center gap-2 text-[11px] text-amber-200">
          <Badge tone="amber">SIMULASI</Badge> {demoCount} dari {rows.length} kontainer di halaman ini berasal dari data demo, bukan BAPLIE nyata.
        </p>
      )}

      <Card title="Rekomendasi penempatan">
        <RecommendationTable
          rows={rows}
          isLoading={containers.isLoading}
          error={containers.error as Error | null}
          onRetry={() => void containers.refetch()}
          onSelect={onOpenContainer}
          selectedId={selectedId}
          page={{ total, offset, limit: 200 }}
          onPage={setOffset}
        />
      </Card>

      <ModelCard />

      {demoCount === 0 && rows.length === 0 && <EmptyState>Yard kosong. Mulai dengan memasukkan manifest kedatangan.</EmptyState>}

      <IngestDialog
        open={ingestOpen}
        onClose={() => setIngestOpen(false)}
        onDone={(msg, demo) => {
          setBanner({ msg, demo });
          setIngestOpen(false);
        }}
        blockCount={(blocks.data ?? []).length}
      />
    </div>
  );
}
