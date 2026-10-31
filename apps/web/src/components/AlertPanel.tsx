import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import { api, downloadCsv, resolveAlert, runEws } from '../lib/api';
import { useAlerts } from '../lib/hooks';
import { fmtDateTime, day, pct } from '../lib/format';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Loading } from './ui';

const HISTORY_COLUMNS = [
  { key: 'id', label: 'ID' },
  { key: 'blockId', label: 'Blok' },
  { key: 'severity', label: 'Tingkat' },
  { key: 'currentOccupancyRatio', label: 'Okupansi' },
  { key: 'message', label: 'Pesan' },
  { key: 'triggeredAt', label: 'Muncul' },
  { key: 'resolvedAt', label: 'Selesai' },
];

function History() {
  const hist = useQuery({ queryKey: ['alert-history'], queryFn: () => api.alertHistory(200) });
  return (
    <Card
      title="Riwayat peringatan"
      actions={
        <Button
          onClick={() => downloadCsv(`riwayat-peringatan-${day()}.csv`, HISTORY_COLUMNS, (hist.data ?? []) as unknown as Array<Record<string, unknown>>)}
          aria-label="Ekspor riwayat peringatan ke CSV"
          disabled={!hist.data?.length}
        >
          <Download className="h-3.5 w-3.5" aria-hidden /> Ekspor CSV
        </Button>
      }
    >
      {hist.isLoading ? (
        <Loading label="Memuat riwayat…" />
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
                {['Blok', 'Tingkat', 'Okupansi', 'Status', 'Muncul', 'Selesai'].map((h) => (
                  <th key={h} scope="col" className="p-2 font-medium whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hist.data!.map((a) => (
                <tr key={a.id} className="border-t border-border-subtle">
                  <th scope="row" className="p-2 text-left font-normal text-text-primary">{a.blockId}</th>
                  <td className="p-2"><Badge tone={a.severity === 'CRITICAL' ? 'danger' : 'warn'}>{a.severity === 'CRITICAL' ? 'Kritis' : 'Waspada'}</Badge></td>
                  <td className="tabular p-2 text-text-primary">{pct(a.currentOccupancyRatio)}</td>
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
  const [confirm, setConfirm] = useState<null | 'run' | 'resolve-all'>(null);

  const ews = useMutation({
    mutationFn: runEws,
    onSuccess: (r) => {
      setMsg(`Pemeriksaan selesai: ${r.created} peringatan baru, ${r.autoResolved} ditutup otomatis.`);
      void qc.invalidateQueries({ queryKey: ['alerts'] });
      void qc.invalidateQueries({ queryKey: ['alert-history'] });
    },
    onError: (e: Error) => setMsg(`Pemeriksaan gagal: ${e.message}. Pastikan server berjalan lalu jalankan lagi.`),
  });

  const resolve = useMutation({
    mutationFn: resolveAlert,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['alerts'] }),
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
        title="Peringatan dini okupansi"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setConfirm('run')}>Jalankan pemeriksaan okupansi</Button>
            <Button disabled={list.length === 0} onClick={() => setConfirm('resolve-all')}>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Selesaikan semua ({list.length})
            </Button>
          </div>
        }
      >
        {/* Live region sudah ada di DOM sebelum teksnya berubah. */}
        <p role="status" className={`mb-3 rounded-md border p-2 text-xs ${msg ? 'border-border-default bg-bg-raised text-text-primary' : 'sr-only'}`}>
          {msg}
        </p>
        {alerts.isLoading ? (
          <Loading label="Memuat peringatan…" />
        ) : alerts.isError ? (
          <ErrorState error={alerts.error as Error} onRetry={() => void alerts.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState title="Tidak ada peringatan aktif">Semua blok dalam batas aman. Pemeriksaan berikutnya berjalan otomatis.</EmptyState>
        ) : (
          <ul className="space-y-2">
            {list.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger-border bg-danger-subtle p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-danger-text" aria-hidden />
                  <Badge tone={a.severity === 'CRITICAL' ? 'danger' : 'warn'}>{a.severity === 'CRITICAL' ? 'Kritis' : 'Waspada'}</Badge>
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
        open={confirm === 'run'}
        title="Jalankan pemeriksaan okupansi?"
        body="Pemeriksaan membaca semua blok dan bisa membuat peringatan baru, maksimal satu per blok per tingkat. Data kontainer tidak diubah."
        confirmLabel="Jalankan pemeriksaan"
        onConfirm={() => { setConfirm(null); ews.mutate(); }}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'resolve-all'}
        title={`Selesaikan ${list.length} peringatan sekaligus?`}
        body="Semua peringatan aktif ditandai selesai dan hilang dari daftar aktif. Peringatan tetap tercatat di riwayat, jadi belum ada pembatalan otomatis."
        confirmLabel="Selesaikan semua peringatan"
        onConfirm={() => { setConfirm(null); void resolveAll(); }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
