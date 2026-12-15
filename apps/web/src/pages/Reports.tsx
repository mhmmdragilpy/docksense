import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, MoveRight } from 'lucide-react';
import { api, downloadCsv, type ContainerRow } from '../lib/api';
import { day, pct } from '../lib/format';
import { useAlerts, useBlocks, useMlHealth } from '../lib/hooks';
import { RecommendationTable } from '../components/RecommendationTable';
import { Badge, Button, Card, ConfirmDialog, ErrorState, FIELD_CLASS, Loading } from '../components/ui';

const ALERT_COLUMNS = [
  { key: 'id', label: 'ID' },
  { key: 'blockId', label: 'Blok' },
  { key: 'detectionMode', label: 'Mode' },
  { key: 'severity', label: 'Tingkat' },
  { key: 'currentOccupancyRatio', label: 'Okupansi' },
  { key: 'projectedOccupancyRatio', label: 'Okupansi proyeksi' },
  { key: 'projectionHorizonHours', label: 'Horizon (jam)' },
  { key: 'message', label: 'Pesan' },
  { key: 'triggeredAt', label: 'Muncul' },
  { key: 'resolvedAt', label: 'Selesai' },
];

export function Reports() {
  const qc = useQueryClient();
  const blocks = useBlocks();
  const alerts = useAlerts();
  const history = useQuery({ queryKey: ['alert-history'], queryFn: () => api.alertHistory(1000) });
  const ml = useMlHealth();

  const [offset, setOffset] = useState(0);
  const PAGE = 50;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const containers = useQuery({
    queryKey: ['containers', 'reports', offset],
    queryFn: () => api.containers({ offset, limit: PAGE }),
  });

  const reassign = useMutation({
    mutationFn: () => api.reassign([...selected], target),
    onSuccess: (r) => {
      setMsg({ ok: true, text: `${r.moved} kontainer dipindah ke blok ${r.blockId} (terpakai ${r.usedAfter} TEU). Slot lama dikosongkan.` });
      setSelected(new Set());
      void qc.invalidateQueries();
    },
    onError: (e: Error) => setMsg({ ok: false, text: `${e.message}. Periksa kapasitas dan zonasi blok lalu coba lagi.` }),
  });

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

  const allAlerts = history.data ?? [];
  const in24h = allAlerts.filter((a) => new Date(a.triggeredAt).getTime() >= Date.now() - 24 * 3600_000);
  const current = (blocks.data ?? []).reduce((s, b) => s + b.currentTeu, 0);
  const capacity = (blocks.data ?? []).reduce((s, b) => s + b.capacityTeu, 0);
  const targetBlock = blocks.data?.find((b) => b.blockId === target);
  const selectedRows = (containers.data?.data ?? []).filter((r) => selected.has(r.id));
  const needTeu = selectedRows.reduce((s, r) => s + (r.size === 40 ? 2 : 1), 0);

  return (
    <div className="space-y-4 md:space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-text-primary">Laporan & penugasan shift</h1>
        <p className="text-sm text-text-secondary">Bukti kerja shift dalam CSV dan pemindahan kontainer antar blok.</p>
      </div>

      <p
        role="status"
        className={`min-h-0 rounded-lg border p-3 text-xs ${
          !msg ? 'hidden' : msg.ok ? 'border-accent-border bg-accent-subtle text-accent-text' : 'border-danger-border bg-danger-subtle text-danger-text'
        }`}
      >
        {msg?.text}
      </p>

      <Card title={`Ringkasan ${day()}`}>
        {blocks.isLoading ? (
          <Loading label="Memuat ringkasan…" />
        ) : blocks.isError ? (
          <ErrorState error={blocks.error as Error} onRetry={() => void blocks.refetch()} />
        ) : (
          <dl className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
            <div><dt className="text-text-secondary">Okupansi yard</dt><dd className="tabular mt-0.5 text-xl font-semibold text-text-primary">{pct(capacity ? current / capacity : 0)}</dd></div>
            <div><dt className="text-text-secondary">TEU terpakai</dt><dd className="tabular mt-0.5 text-xl font-semibold text-text-primary">{current.toLocaleString('id-ID')} / {capacity.toLocaleString('id-ID')}</dd></div>
            <div><dt className="text-text-secondary">Peringatan aktif</dt><dd className="tabular mt-0.5 text-xl font-semibold text-text-primary">{(alerts.data ?? []).length}</dd></div>
            <div><dt className="text-text-secondary">Peringatan 24 jam</dt><dd className="tabular mt-0.5 text-xl font-semibold text-text-primary">{in24h.length}</dd></div>
          </dl>
        )}
        <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          Status ML:{' '}
          {ml.isError ? <Badge tone="danger">offline</Badge> : ml.data ? <Badge tone="safe">online · {ml.data.variant}</Badge> : <Badge>memeriksa…</Badge>}
          <span>· Blok dipantau: {(blocks.data ?? []).length}</span>
        </p>
      </Card>

      <Card title="Unduh laporan">
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() =>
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
              )
            }
          >
            <Download className="h-3.5 w-3.5" aria-hidden /> Ringkasan shift
          </Button>
          <Button onClick={() => void exportContainers()}>
            <Download className="h-3.5 w-3.5" aria-hidden /> Kontainer + rekomendasi
          </Button>
          <Button
            onClick={() => downloadCsv(`peringatan-${day()}.csv`, ALERT_COLUMNS, allAlerts as unknown as Array<Record<string, unknown>>)}
            disabled={allAlerts.length === 0}
          >
            <Download className="h-3.5 w-3.5" aria-hidden /> Riwayat peringatan
          </Button>
        </div>
        <p className="mt-2 max-w-prose text-xs leading-relaxed text-text-secondary">
          Kontainer diekspor seluruhnya, bukan hanya halaman aktif. Header selalu ada. Kolom “Asal data” membedakan BAPLIE nyata dan SIMULASI.
        </p>
      </Card>

      <Card
        title="Pindahkan kontainer terpilih"
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs text-text-secondary" htmlFor="target-block">
              Blok tujuan
              <select
                id="target-block"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className={FIELD_CLASS}
              >
                <option value="">Pilih blok…</option>
                {(blocks.data ?? []).map((b) => (
                  <option key={b.blockId} value={b.blockId}>
                    {b.blockId} · {b.currentTeu}/{b.capacityTeu} TEU
                  </option>
                ))}
              </select>
            </label>
            <Button variant="primary" disabled={!selected.size || !target} onClick={() => setConfirm(true)}>
              <MoveRight className="h-3.5 w-3.5" aria-hidden /> Pindahkan {selected.size || ''}
            </Button>
          </div>
        }
      >
        {containers.isLoading ? (
          <Loading label="Memuat kontainer…" />
        ) : containers.isError ? (
          <ErrorState error={containers.error as Error} onRetry={() => void containers.refetch()} />
        ) : (
          <RecommendationTable
            rows={containers.data?.data ?? []}
            isLoading={false}
            error={null}
            onRetry={() => void containers.refetch()}
            page={{ total: containers.data?.total ?? 0, offset, limit: PAGE }}
            onPage={setOffset}
            selectable
            selected={selected}
            onSelectedChange={setSelected}
          />
        )}
      </Card>

      <ConfirmDialog
        open={confirm}
        title={`Pindahkan ${selected.size} kontainer ke blok ${target}?`}
        body={`Butuh ${needTeu} TEU. Blok ${target} terpakai ${targetBlock?.currentTeu ?? 0}/${targetBlock?.capacityTeu ?? 0} TEU. Slot lama dikosongkan sampai ada alokasi baru.`}
        confirmLabel="Pindahkan kontainer"
        onConfirm={() => {
          setConfirm(false);
          reassign.mutate();
        }}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
