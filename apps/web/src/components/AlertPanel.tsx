import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Play } from 'lucide-react';
import { api, downloadCsv, resolveAlert, runEws, type AlertItem } from '../lib/api';
import { useAlerts } from '../lib/hooks';
import { fmtDateTime, day, pct } from '../lib/format';
import { Badge, Button, Card, ConfirmDialog, DetectionBadge, EmptyState, ErrorState, TableSkeleton } from './ui';

const HISTORY_COLUMNS = [
  { key: 'id', label: 'ID' },
  { key: 'blockId', label: 'Blok' },
  { key: 'detectionMode', label: 'Mode' },
  { key: 'severity', label: 'Tingkat' },
  { key: 'currentOccupancyRatio', label: 'Okupansi' },
  { key: 'projectedOccupancyRatio', label: 'Okupansi proyeksi' },
  { key: 'projectionHorizonHours', label: 'Horizon (jam)' },
  { key: 'queuedContainers', label: 'Antrean (unit)' },
  { key: 'message', label: 'Pesan' },
  { key: 'triggeredAt', label: 'Muncul' },
  { key: 'resolvedAt', label: 'Selesai' },
];

function severityBadge(sev: AlertItem['severity']) {
  if (sev === 'OVERFLOW') return <Badge tone="danger">Overflow</Badge>;
  if (sev === 'CRITICAL') return <Badge tone="danger">Kritis</Badge>;
  return <Badge tone="warn">Waspada</Badge>;
}

function History() {
  const hist = useQuery({ queryKey: ['alert-history'], queryFn: () => api.alertHistory(200) });
  return (
    <Card
      title="Riwayat peringatan"
      actions={
        <Button
          onClick={() =>
            downloadCsv(
              `riwayat-peringatan-${day()}.csv`,
              HISTORY_COLUMNS,
              (hist.data ?? []) as unknown as Array<Record<string, unknown>>,
            )
          }
          aria-label="Ekspor riwayat peringatan ke CSV"
          disabled={!hist.data?.length}
        >
          <Download className="h-3.5 w-3.5" aria-hidden /> Ekspor CSV
        </Button>
      }
    >
      {hist.isLoading ? (
        <TableSkeleton rows={4} />
      ) : hist.isError ? (
        <ErrorState error={hist.error as Error} onRetry={() => void hist.refetch()} />
      ) : (hist.data ?? []).length === 0 ? (
        <EmptyState title="Belum ada riwayat">Peringatan yang pernah muncul akan tercatat di sini.</EmptyState>
      ) : (
        <div className="max-h-80 overflow-auto rounded-lg border border-border-subtle">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Riwayat peringatan okupansi, terbaru di atas</caption>
            <thead className="sticky top-0 bg-bg-raised text-text-secondary">
              <tr>
                {['Blok', 'Mode', 'Tingkat', 'Okupansi', 'Antrean', 'Status', 'Muncul', 'Selesai'].map((h) => (
                  <th key={h} scope="col" className="p-2 font-medium whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hist.data!.map((a) => (
                <tr key={a.id} className="border-t border-border-subtle hover:bg-bg-hover">
                  <th scope="row" className="p-2 text-left font-normal text-text-primary">Blok {a.blockId}</th>
                  <td className="p-2"><DetectionBadge mode={a.detectionMode} /></td>
                  <td className="p-2">{severityBadge(a.severity)}</td>
                  <td className="p-2 text-text-primary">
                    <span className="tabular">{pct(a.currentOccupancyRatio)}</span>
                    {a.detectionMode === 'projected' && a.projectedOccupancyRatio != null && (
                      <span className="tabular ml-1 text-text-secondary">→ {pct(a.projectedOccupancyRatio)}</span>
                    )}
                  </td>
                  <td className="tabular p-2 text-text-secondary">
                    {(a.queuedContainers ?? 0) > 0 ? `${a.queuedContainers} unit (${a.queuedTeu ?? 0} TEU)` : '–'}
                  </td>
                  <td className="p-2 text-text-secondary">{a.isResolved ? 'Selesai' : 'Aktif'}</td>
                  <td className="tabular p-2 whitespace-nowrap text-text-secondary">{fmtDateTime(a.triggeredAt)}</td>
                  <td className="tabular p-2 whitespace-nowrap text-text-secondary">{a.resolvedAt ? fmtDateTime(a.resolvedAt) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function AlertPanel() {
  const qc = useQueryClient();
  const alerts = useAlerts();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmResolveAll, setConfirmResolveAll] = useState(false);

  const ews = useMutation({
    mutationFn: () => runEws('both', 6),
    onSuccess: (r) => {
      const rx = r.reactive?.created ?? 0;
      const px = r.projected?.created ?? 0;
      setMsg(
        `Pemeriksaan EWS (Reaktif + Proyeksi 6j) selesai: ${rx} peringatan reaktif, ${px} peringatan proyektif, ${r.autoResolved} ditutup otomatis.`,
      );
      void qc.invalidateQueries({ queryKey: ['alerts'] });
      void qc.invalidateQueries({ queryKey: ['alert-history'] });
      void qc.invalidateQueries({ queryKey: ['projection'] });
      void qc.invalidateQueries({ queryKey: ['blocks'] });
      void qc.invalidateQueries({ queryKey: ['yard-queue'] });
    },
    onError: (e: Error) => setMsg(`Pemeriksaan gagal: ${e.message}. Pastikan server berjalan lalu jalankan lagi.`),
  });

  const resolve = useMutation({
    mutationFn: resolveAlert,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['alerts'] });
      void qc.invalidateQueries({ queryKey: ['alert-history'] });
    },
    onError: (e: Error) => setMsg(`Gagal menandai selesai: ${e.message}. Muat ulang daftar lalu coba lagi.`),
  });

  const resolveAll = async () => {
    const ids = (alerts.data ?? []).map((a) => a.id);
    await Promise.all(ids.map((id) => resolve.mutateAsync(id)));
    setMsg(`${ids.length} peringatan ditandai selesai.`);
    await qc.invalidateQueries({ queryKey: ['alerts'] });
    await qc.invalidateQueries({ queryKey: ['alert-history'] });
  };

  const list = alerts.data ?? [];

  return (
    <div className="space-y-4 md:space-y-5">
      <Card
        title="Peringatan dini okupansi (Reaktif & Proyektif)"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={ews.isPending} onClick={() => ews.mutate()}>
              <Play className="h-3.5 w-3.5" aria-hidden />
              {ews.isPending ? 'Memeriksa EWS…' : 'Jalankan pemeriksaan EWS'}
            </Button>
            <Button disabled={list.length === 0} onClick={() => setConfirmResolveAll(true)}>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Selesaikan semua ({list.length})
            </Button>
          </div>
        }
      >
        <p role="status" className={`mb-3 rounded-md border p-2 text-xs ${msg ? 'border-border-default bg-bg-raised text-text-primary' : 'sr-only'}`}>
          {msg}
        </p>
        {alerts.isLoading ? (
          <TableSkeleton rows={3} />
        ) : alerts.isError ? (
          <ErrorState error={alerts.error as Error} onRetry={() => void alerts.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState title="Tidak ada peringatan aktif">
            Semua blok berada di bawah ambang waspada (75%) dan belum ada gelombang masuk yang memicu proyeksi krisis.
          </EmptyState>
        ) : (
          <ul className="space-y-2">
            {list.map((a) => (
              <li
                key={a.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-xs ${
                  a.severity === 'WARNING'
                    ? 'border-warn-border bg-warn-subtle'
                    : 'border-danger-border bg-danger-subtle'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <AlertTriangle
                    className={`h-4 w-4 ${a.severity === 'WARNING' ? 'text-warn-text' : 'text-danger-text'}`}
                    aria-hidden
                  />
                  <DetectionBadge mode={a.detectionMode} />
                  {severityBadge(a.severity)}
                  <span className="text-text-primary">{a.message}</span>
                  <span className="tabular text-text-secondary">{fmtDateTime(a.triggeredAt)}</span>
                </div>
                <Button onClick={() => resolve.mutate(a.id)} aria-label={`Tandai selesai peringatan blok ${a.blockId}`}>
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Selesai
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <History />

      <ConfirmDialog
        open={confirmResolveAll}
        title={`Selesaikan ${list.length} peringatan sekaligus?`}
        body="Semua peringatan aktif ditandai selesai dan hilang dari daftar aktif. Peringatan tetap tercatat di riwayat."
        confirmLabel="Selesaikan semua peringatan"
        onConfirm={() => {
          setConfirmResolveAll(false);
          void resolveAll();
        }}
        onCancel={() => setConfirmResolveAll(false)}
      />
    </div>
  );
}
