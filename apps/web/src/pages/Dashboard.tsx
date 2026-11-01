import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Package, Upload } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAlerts, useBlocks, useYardSummary } from '../lib/hooks';
import { KpiStrip } from '../components/KpiStrip';
import { RecommendationTable } from '../components/RecommendationTable';
import { IngestDialog } from '../components/IngestDialog';
import { ModelCard } from '../components/ModelCard';
import { Badge, Button, Card, ErrorState, Loading } from '../components/ui';

export interface PageProps {
  onOpenContainer: (c: import('../lib/api').ContainerRow) => void;
  selectedId?: string | null;
}

export function Dashboard({ onOpenContainer, selectedId }: PageProps) {
  const blocks = useBlocks();
  const alerts = useAlerts();
  const summary = useYardSummary();
  const [offset, setOffset] = useState(0);
  const PAGE = 50;
  const containers = useQuery({
    queryKey: ['containers', 'all', Math.floor(offset / PAGE)],
    queryFn: () => api.containers({ offset: Math.floor(offset / PAGE) * PAGE, limit: PAGE }),
  });
  const [ingestOpen, setIngestOpen] = useState(false);
  const [banner, setBanner] = useState<{ msg: string; demo: boolean } | null>(null);

  const rows = containers.data?.data ?? [];
  const total = containers.data?.total ?? 0;
  const demoCount = rows.filter((r) => r.origin === 'SIMULASI').length;
  const topAlerts = (alerts.data ?? []).slice(0, 3);

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-text-primary">Ringkasan shift</h1>
          <p className="text-sm text-text-secondary">Kondisi yard saat ini dan pekerjaan yang menunggu.</p>
        </div>
        <Button variant="primary" onClick={() => setIngestOpen(true)}>
          <Package className="h-3.5 w-3.5" aria-hidden /> Masukkan manifest
        </Button>
      </div>

      {banner && (
        <p
          role="status"
          className={`flex flex-wrap items-center gap-2 rounded-lg border p-3 text-xs ${
            banner.demo ? 'border-warn-border bg-warn-subtle text-warn-text' : 'border-accent-border bg-accent-subtle text-accent-text'
          }`}
        >
          {banner.demo && <Badge tone="warn">SIMULASI</Badge>}
          {banner.msg}
        </p>
      )}

      {blocks.isError && <ErrorState error={blocks.error as Error} onRetry={() => void blocks.refetch()} />}
      {blocks.isLoading ? (
        <Loading label="Memuat status yard…" />
      ) : (
        <KpiStrip blocks={blocks.data ?? []} summary={summary.data} alertCount={(alerts.data ?? []).length} />
      )}

      <Card
        title={<span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-danger-text" aria-hidden />Perlu perhatian</span>}
        actions={<a href="#/alerts" className="rounded text-xs font-semibold text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Lihat semua peringatan</a>}
      >
        {alerts.isError ? (
          <ErrorState error={alerts.error as Error} onRetry={() => void alerts.refetch()} />
        ) : topAlerts.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-safe-text">
            <CheckCircle2 className="h-4 w-4" aria-hidden /> Semua blok dalam batas aman.
          </p>
        ) : (
          <ul className="space-y-2">
            {topAlerts.map((a) => (
              <li key={a.id} className="flex items-center gap-2 rounded-md border border-danger-border bg-danger-subtle p-2 text-xs text-text-primary">
                <Badge tone={a.severity === 'CRITICAL' ? 'danger' : 'warn'}>{a.severity === 'CRITICAL' ? 'Kritis' : 'Waspada'}</Badge>
                {a.message}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {demoCount > 0 && (
        <p className="flex items-center gap-2 text-xs text-warn-text">
          <Badge tone="warn">SIMULASI</Badge> {demoCount} dari {rows.length} kontainer di halaman ini berasal dari data demo, bukan BAPLIE nyata.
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
          page={{ total, offset, limit: PAGE }}
          onPage={setOffset}
        />
      </Card>

      <ModelCard />

      {rows.length === 0 && !containers.isLoading && (
        <Button onClick={() => setIngestOpen(true)}><Upload className="h-3.5 w-3.5" aria-hidden /> Mulai dengan memasukkan manifest</Button>
      )}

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
