import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, MoveRight } from 'lucide-react';
import { api, downloadCsv, type ContainerRow } from '../lib/api';
import { useAlerts, useBlocks, useMlHealth } from '../lib/hooks';
import { RecommendationTable } from '../components/RecommendationTable';
import { Badge, Button, Card, ConfirmDialog, ErrorState, Loading, pct } from '../components/ui';

const day = () => new Date().toISOString().slice(0, 10);

export function Reports() {
  const qc = useQueryClient();
  const blocks = useBlocks();
  const alerts = useAlerts();
  const history = useQuery({ queryKey: ['alert-history'], queryFn: () => api.alertHistory(1000) });
  const ml = useMlHealth();

  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState('');
  const [confirm, setConfirm] = useState<null | 'reassign'>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const containers = useQuery({
    queryKey: ['containers', 'reports', offset],
    queryFn: () => api.containers({ offset, limit: 200 }),
  });

  const reassign = useMutation({
    mutationFn: () => api.reassign([...selected], target),
    onSuccess: (r) => {
      setMsg(`Berhasil: ${r.moved} kontainer dipindah ke blok ${r.blockId} (terpakai ${r.usedAfter} TEU). Posisi slot dikosongkan.`);
      setSelected(new Set());
      void qc.invalidateQueries();
    },
    onError: (e: Error) => setMsg(`Gagal: ${e.message}`),
  });

  const exportSummary = () =>
    downloadCsv(
      `ringkasan-shift-${day()}.csv`,
      [
        { key: 'blok', label: 'Blok' },
        { key: 'terpakai_teu', label: 'Terpakai (TEU)' },
        { key: 'kapasitas_teu', label: 'Kapasitas (TEU)' },
        { key: 'okupansi', label: 'Okupansi' },
        { key: 'status', label: 'Status' },
        { key: 'dimensi', label: 'Dimensi (bay x row x tier)' },
      ],
      (blocks.data ?? []).map((b) => ({
        blok: b.blockId,
        terpakai_teu: b.currentTeu,
        kapasitas_teu: b.capacityTeu,
        okupansi: pct(b.occupancyRatio),
        status: b.status,
        dimensi: `${b.maxBays}x${b.maxRows}x${b.maxTiers}`,
      })),
    );

  const containerColumns = [
    { key: 'containerNumber', label: 'Kontainer' },
    { key: 'size', label: 'Ukuran (ft)' },
    { key: 'predictedCluster', label: 'Klaster' },
    { key: 'predictedDwellHours', label: 'Median (jam)' },
    { key: 'predictedP25Hours', label: 'q25 (jam)' },
    { key: 'predictedP75Hours', label: 'q75 (jam)' },
    { key: 'predictedP90Hours', label: 'q90 (jam)' },
    { key: 'ciLowHours', label: 'Batas bawah 90% (jam)' },
    { key: 'ciHighHours', label: 'Batas atas 90% (jam)' },
    { key: 'riskLevel', label: 'Risiko' },
    { key: 'assignedBlockId', label: 'Blok' },
    { key: 'origin', label: 'Asal data' },
  ];

  /** Ekspor seluruh kontainer aktif (bukan hanya halaman terlihat) — dibaca per 500 baris. */
  const exportContainers = async () => {
    const all: ContainerRow[] = [];
    for (let off = 0; ; off += 500) {
      const p = await api.containers({ offset: off, limit: 500 });
      all.push(...p.data);
      if (off + 500 >= p.total) break;
    }
    downloadCsv(`kontainer-${day()}.csv`, containerColumns, all as unknown as Array<Record<string, unknown>>);
  };

  const allAlerts = (history.data ?? []).length >= 0 ? (history.data ?? []) : [];
  const in24h = allAlerts.filter((a) => new Date(a.triggeredAt).getTime() >= Date.now() - 24 * 3600_000);
  const current = (blocks.data ?? []).reduce((s, b) => s + b.currentTeu, 0);
  const capacity = (blocks.data ?? []).reduce((s, b) => s + b.capacityTeu, 0);
  const targetBlock = blocks.data?.find((b) => b.blockId === target);
  const selectedRows = (containers.data?.data ?? []).filter((r) => selected.has(r.id));
  const needTeu = selectedRows.reduce((s, r) => s + (r.size === 40 ? 2 : 1), 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-white">Laporan & penugasan shift</h1>
        <p className="text-xs text-slate-300">Bukti kerja shift (CSV) dan pemindahan blok untuk kontainer terpilih.</p>
      </div>

      {msg && <p role="status" className="rounded-lg border border-blue-700 bg-blue-950/50 p-3 text-xs text-blue-200">{msg}</p>}

      <Card title={`Ringkasan ${day()}`}>
        <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div><dt className="text-slate-300">Okupansi yard</dt><dd className="text-lg font-bold text-white">{pct(capacity ? current / capacity : 0)}</dd></div>
          <div><dt className="text-slate-300">TEU terpakai</dt><dd className="text-lg font-bold text-white">{current} / {capacity}</dd></div>
          <div><dt className="text-slate-300">Peringatan aktif</dt><dd className="text-lg font-bold text-white">{(alerts.data ?? []).length}</dd></div>
          <div><dt className="text-slate-300">Peringatan 24 jam</dt><dd className="text-lg font-bold text-white">{in24h.length}</dd></div>
        </dl>
        <p className="mt-2 text-[11px] text-slate-300">
          Status ML: {ml.isError ? <Badge tone="red">offline</Badge> : ml.data ? <Badge tone="green">online · {ml.data.variant}</Badge> : 'memeriksa…'}
          {' · '}Blok dipantau: {(blocks.data ?? []).length}
        </p>
      </Card>

      <Card title="Unduh laporan">
        <div className="flex flex-wrap gap-2">
          <Button onClick={exportSummary} aria-label="Unduh ringkasan shift CSV"><Download className="h-3.5 w-3.5" aria-hidden /> Ringkasan shift</Button>
          <Button onClick={() => void exportContainers()} aria-label="Unduh daftar kontainer CSV"><Download className="h-3.5 w-3.5" aria-hidden /> Kontainer + rekomendasi</Button>
          <Button
            onClick={() =>
              downloadCsv(
                `peringatan-${day()}.csv`,
                [
                  { key: 'id', label: 'ID' },
                  { key: 'blockId', label: 'Blok' },
                  { key: 'severity', label: 'Tingkat' },
                  { key: 'currentOccupancyRatio', label: 'Okupansi' },
                  { key: 'message', label: 'Pesan' },
                  { key: 'triggeredAt', label: 'Muncul' },
                  { key: 'resolvedAt', label: 'Selesai' },
                ],
                allAlerts as unknown as Array<Record<string, unknown>>,
              )
            }
            aria-label="Unduh peringatan CSV"
          >
            <Download className="h-3.5 w-3.5" aria-hidden /> Riwayat peringatan
          </Button>
        </div>
        <p className="mt-2 text-[11px] text-slate-300">
          Kontainer diekspor seluruhnya (bukan hanya halaman aktif). Header selalu ada; kolom “Asal data”
          membedakan <code>BAPLIE</code> nyata dan <code>SIMULASI</code>.
        </p>
      </Card>

      <Card
        title="Ganti blok terpilih"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[11px] text-slate-300" htmlFor="target-block">Blok tujuan</label>
            <select
              id="target-block"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            >
              <option value="">Pilih blok…</option>
              {(blocks.data ?? []).map((b) => (
                <option key={b.blockId} value={b.blockId}>
                  {b.blockId} · {b.currentTeu}/{b.capacityTeu} TEU
                </option>
              ))}
            </select>
            <Button variant="warn" disabled={!selected.size || !target} onClick={() => setConfirm('reassign')}>
              <MoveRight className="h-3.5 w-3.5" aria-hidden /> Pindahkan {selected.size || ''}
            </Button>
          </div>
        }
      >
        {containers.isLoading ? (
          <Loading />
        ) : containers.isError ? (
          <ErrorState error={containers.error as Error} onRetry={() => void containers.refetch()} />
        ) : (
          <RecommendationTable
            rows={containers.data?.data ?? []}
            isLoading={false}
            error={null}
            onRetry={() => void containers.refetch()}
            page={{ total: containers.data?.total ?? 0, offset, limit: 200 }}
            onPage={setOffset}
            selectable
            selected={selected}
            onSelectedChange={setSelected}
          />
        )}
      </Card>

      <ConfirmDialog
        open={confirm === 'reassign'}
        title={`Pindahkan ${selected.size} kontainer ke blok ${target}?`}
        body={`Butuh ${needTeu} TEU. Blok ${target} terpakai ${targetBlock?.currentTeu ?? 0}/${targetBlock?.capacityTeu ?? 0} TEU. Posisi slot lama dikosongkan sampai ada alokasi baru.`}
        confirmLabel="Ya, pindahkan"
        onConfirm={() => {
          setConfirm(null);
          reassign.mutate();
        }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
