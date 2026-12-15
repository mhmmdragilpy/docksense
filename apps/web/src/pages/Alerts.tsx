import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { SlidersHorizontal } from 'lucide-react';
import { api, type YardCapacityPresetId } from '../lib/api';
import { useBlocks, useCapacityPresets, useYardQueue } from '../lib/hooks';
import { pct } from '../lib/format';
import { AlertPanel } from '../components/AlertPanel';
import { OverflowQueueCard } from '../components/OverflowQueueCard';
import { ProjectionCard } from '../components/ProjectionCard';
import { Badge, Button, Card, ThresholdMeter } from '../components/ui';

export function Alerts() {
  const qc = useQueryClient();
  const blocks = useBlocks();
  const presets = useCapacityPresets();
  const queue = useYardQueue();
  const [presetMsg, setPresetMsg] = useState<string | null>(null);
  const [dispatchMsg, setDispatchMsg] = useState<string | null>(null);

  const applyPresetMut = useMutation({
    mutationFn: (presetId: YardCapacityPresetId) => api.applyCapacityPreset(presetId),
    onSuccess: (res) => {
      setPresetMsg(
        `Profil kapasitas "${res.label}" diterapkan (${res.totalCapacityTeu.toLocaleString('id-ID')} TEU). EWS diperbarui: ${res.ews.reactive.created} reaktif, ${res.ews.projected.created} proyektif.`,
      );
      void qc.invalidateQueries();
    },
    onError: (e: Error) => setPresetMsg(`Gagal mengubah kapasitas: ${e.message}`),
  });

  const dispatchMut = useMutation({
    mutationFn: () => api.dispatchYardQueue({ limit: 200 }),
    onSuccess: (res) => {
      setDispatchMsg(
        res.dispatchedCount > 0
          ? `${res.dispatchedCount} kontainer berhasil dipromosikan dari Antrean Overflow ke blok tersedia. Sisa antrean: ${res.remainingQueued}.`
          : `Belum ada slot kosong yang cukup untuk mempromosikan antrean (${res.remainingQueued} masih menunggu). Naikkan kapasitas atau tunggu truk keluar.`,
      );
      void qc.invalidateQueries();
    },
    onError: (e: Error) => setDispatchMsg(`Gagal memproses antrean: ${e.message}`),
  });

  const blockList = blocks.data ?? [];
  const totalCapTeu = blockList.reduce((s, b) => s + b.capacityTeu, 0);
  const totalCurTeu = blockList.reduce((s, b) => s + b.currentTeu, 0);
  const totalQueued = queue.data?.totalQueued ?? 0;
  const totalQueuedTeu = queue.data?.totalQueuedTeu ?? 0;

  return (
    <div className="space-y-4 md:space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-text-primary">Peringatan Dini (EWS) &amp; Antrean Overflow</h1>
        <p className="text-sm text-text-secondary">
          Pusat kendali kapasitas lapangan, peringatan reaktif (&ge;75% Waspada, &ge;85% Kritis, &gt;100% Overflow),
          proyeksi gelombang masuk, serta Daftar Antrean Overflow nyata untuk kontainer yang melebihi kapasitas.
        </p>
      </div>

      {/* Pengaturan Profil Kapasitas Lapangan untuk Uji Bawah vs. Lebih dari Kapasitas */}
      <Card
        title={
          <span className="flex flex-wrap items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-accent-text" aria-hidden />
            Kalibrasi Kapasitas Yard Produksi
            <Badge tone="accent">
              {totalCurTeu.toLocaleString('id-ID')} / {totalCapTeu.toLocaleString('id-ID')} TEU (
              {totalCapTeu > 0 ? pct(totalCurTeu / totalCapTeu) : '0%'})
            </Badge>
            {totalQueued > 0 && (
              <Badge tone="danger">{totalQueued} kontainer ({totalQueuedTeu} TEU) di antrean</Badge>
            )}
            {presets.data?.activePreset === 'custom' && (
              <Badge tone="neutral">Profil Kustom ({totalCapTeu.toLocaleString('id-ID')} TEU)</Badge>
            )}
          </span>
        }
      >
        <p className="mb-3 text-xs leading-relaxed text-text-secondary">
          Pilih profil kapasitas untuk menguji respons EWS terhadap data yard saat ini. Profil default terkalibrasi
          terhadap puncak historis dataset Mendeley (5.592 TEU); gunakan <strong className="text-text-primary">Mode Uji Ketat</strong> saat
          mendemonstrasikan overflow menggunakan batch kecil (50–300 kontainer).
        </p>
        <div className="mb-3 max-w-xl">
          <ThresholdMeter
            ratio={totalCapTeu > 0 ? (totalCurTeu + totalQueuedTeu) / totalCapTeu : 0}
            warnAt={0.75}
            critAt={0.85}
            size="md"
            label="Okupansi total yard produksi termasuk antrean overflow"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {(presets.data?.presets ?? []).map((p) => {
            const isActive = presets.data?.activePreset === p.id;
            return (
              <Button
                key={p.id}
                variant={isActive ? 'primary' : 'neutral'}
                disabled={applyPresetMut.isPending}
                onClick={() => applyPresetMut.mutate(p.id)}
              >
                {p.label}
              </Button>
            );
          })}
        </div>
        {presetMsg && (
          <p role="status" className="mt-2.5 rounded-md border border-border-default bg-bg-raised p-2 text-xs text-text-primary">
            {presetMsg}
          </p>
        )}
      </Card>

      {/* Daftar Antrean Overflow Persisten (Bukti Nyata Kapasitas Terlampaui) */}
      <OverflowQueueCard
        title="Daftar Antrean Overflow Produksi (Status QUEUED)"
        subtitle="Kontainer yang ditolak masuk blok saat kapasitas TEU/slot penuh akan tertahan di sini sebagai bukti nyata overflow hingga slot tersedia."
        rows={(queue.data?.data ?? []).map((q) => ({
          queuePosition: q.queuePosition,
          id: q.id,
          containerNumber: q.containerNumber,
          shippingLine: q.shippingLine,
          companyName: q.companyName,
          size: q.size,
          teu: q.teu,
          isoCode: q.isoCode,
          arrivalAt: q.arrivalAt,
          predictedDwellHours: q.predictedDwellHours,
          cluster: q.cluster,
          targetBlockOrZone: `Blok ${q.preferredBlockId}`,
          reason: q.queueReason,
        }))}
        totalTeu={totalQueuedTeu}
        onDispatch={() => dispatchMut.mutate()}
        dispatchPending={dispatchMut.isPending}
        dispatchMessage={dispatchMsg}
        exportPrefix="antrean-overflow-produksi"
      />

      <AlertPanel />
      <ProjectionCard />
    </div>
  );
}
