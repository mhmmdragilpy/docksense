import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Gauge } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, downloadCsv, resolveAlert, runEws } from '../lib/api';
import { useAlerts } from '../lib/hooks';
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, Loading, pct } from './ui';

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
    <>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-white">Riwayat peringatan</h2>
        <Button
          onClick={() => downloadCsv(`riwayat-peringatan-${new Date().toISOString().slice(0, 10)}.csv`, HISTORY_COLUMNS, (hist.data ?? []) as unknown as Array<Record<string, unknown>>)}
          aria-label="Ekspor riwayat peringatan ke CSV"
        >
          <Download className="h-3.5 w-3.5" aria-hidden /> Ekspor CSV
        </Button>
      </div>
      {hist.isLoading ? (
        <Loading />
      ) : hist.isError ? (
        <ErrorState error={hist.error as Error} onRetry={() => void hist.refetch()} />
      ) : (hist.data ?? []).length === 0 ? (
        <EmptyState>Belum ada riwayat peringatan.</EmptyState>
      ) : (
        <div className="max-h-80 overflow-auto rounded-lg border border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-900 text-slate-300">
              <tr>
                {['Blok', 'Tingkat', 'Okupansi', 'Status', 'Muncul', 'Selesai'].map((h) => (
                  <th key={h} scope="col" className="p-2 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hist.data!.map((a) => (
                <tr key={a.id} className="border-t border-slate-800/70">
                  <th scope="row" className="p-2 text-left font-normal text-slate-100">{a.blockId}</th>
                  <td className="p-2"><Badge tone={a.severity === 'CRITICAL' ? 'red' : 'amber'}>{a.severity === 'CRITICAL' ? 'Kritis' : 'Waspada'}</Badge></td>
                  <td className="p-2 text-slate-300">{pct(a.currentOccupancyRatio)}</td>
                  <td className="p-2 text-slate-300">{a.isResolved ? 'Selesai' : 'Aktif'}</td>
                  <td className="p-2 text-slate-400">{new Date(a.triggeredAt).toLocaleString('id-ID')}</td>
                  <td className="p-2 text-slate-400">{a.resolvedAt ? new Date(a.resolvedAt).toLocaleString('id-ID') : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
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
    onError: (e: Error) => setMsg(`Pemeriksaan gagal: ${e.message}`),
  });

  const resolve = useMutation({
    mutationFn: resolveAlert,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['alerts'] }),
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
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white">Peringatan dini okupansi</h2>
          <div className="flex gap-2">
            <Button variant="warn" onClick={() => setConfirm('run')} aria-label="Jalankan pemeriksaan okupansi">
              <Gauge className="h-3.5 w-3.5" aria-hidden /> Periksa okupansi sekarang
            </Button>
            <Button variant="danger" disabled={list.length === 0} onClick={() => setConfirm('resolve-all')}>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Selesaikan semua ({list.length})
            </Button>
          </div>
        </div>
        {msg && <p className="mb-3 rounded-lg border border-slate-700 bg-slate-800/70 p-2 text-[11px] text-slate-200">{msg}</p>}
        {alerts.isLoading ? (
          <Loading />
        ) : alerts.isError ? (
          <ErrorState error={alerts.error as Error} onRetry={() => void alerts.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState>Semua blok dalam batas aman. Tidak ada peringatan aktif.</EmptyState>
        ) : (
          <ul className="space-y-2">
            {list.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-800/60 bg-red-950/40 p-3 text-xs">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-red-400" aria-hidden />
                  <Badge tone={a.severity === 'CRITICAL' ? 'red' : 'amber'}>{a.severity === 'CRITICAL' ? 'Kritis' : 'Waspada'}</Badge>
                  <span className="text-slate-100">{a.message}</span>
                </div>
                <Button onClick={() => resolve.mutate(a.id)} aria-label={`Tandai selesai peringatan blok ${a.blockId}`}>
                  <CheckCircle2 className="h-3 w-3" aria-hidden /> Selesai
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <History />
      </section>

      <ConfirmDialog
        open={confirm === 'run'}
        title="Jalankan pemeriksaan okupansi?"
        body="Pemeriksaan membaca semua blok dan dapat membuat peringatan baru (maksimal satu per blok per tingkat). Tidak mengubah data kontainer."
        confirmLabel="Jalankan"
        onConfirm={() => { setConfirm(null); ews.mutate(); }}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'resolve-all'}
        title={`Selesaikan ${list.length} peringatan sekaligus?`}
        body="Semua peringatan aktif akan ditandai selesai dan hilang dari daftar. Peringatan tetap tercatat di riwayat."
        confirmLabel="Ya, selesaikan semua"
        onConfirm={() => { setConfirm(null); void resolveAll(); }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
