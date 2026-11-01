import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MoveRight, X } from 'lucide-react';
import { api, type ContainerRow } from '../lib/api';
import { fmt1 } from '../lib/format';
import { useBlocks, useContainer } from '../lib/hooks';
import { BlockMap } from '../components/BlockMap';
import { YardCanvas, YardLegend } from '../components/YardCanvas';
import { RecommendationTable } from '../components/RecommendationTable';
import { Badge, Button, Card, CLUSTER_BADGE, EmptyState, ErrorState, Loading } from '../components/ui';

const TYPE_LABEL: Record<string, string> = {
  DRY: 'Dry',
  RFR: 'Reefer',
  TNK: 'Tank',
  'O/T': 'Open top',
  OVD: 'Over-dimensional',
  FLT: 'Flat rack',
};

const DOC_LABEL: Record<string, string> = {
  SPPB: 'SPPB (PIB)',
  BC23: 'BC 2.3 (pengeluaran)',
  LAIN2: 'Dokumen lain',
  BCF26: 'BCF 2.6',
  PLP: 'PLP (penimbunan)',
  LELANG: 'Barang lelang',
  TMBLU: 'TMBLU',
  NNMITA: 'NNMITA',
};

function DetailPanel({ c, rows, onClose }: { c: ContainerRow; rows: ContainerRow[]; onClose: () => void }) {
  const load = new Map<string, number>();
  for (const r of rows) if (r.assignedBlockId) load.set(r.assignedBlockId, (load.get(r.assignedBlockId) ?? 0) + (r.size === 40 ? 2 : 1));
  const alternatives = [...load.entries()]
    .filter(([b]) => b !== c.assignedBlockId)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 3);

  return (
    <div className="space-y-3 rounded-lg border border-border-default bg-bg-raised p-4" role="region" aria-label={`Detail kontainer ${c.containerNumber}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono text-sm font-semibold text-text-primary">{c.containerNumber}</p>
          <p className="text-xs text-text-secondary">{c.size} ft · {fmt1(c.weightTon)} ton · {c.status}</p>
        </div>
        <Button aria-label="Tutup detail kontainer" onClick={onClose} className="px-2">
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {c.predictedCluster && <Badge tone={CLUSTER_BADGE[c.predictedCluster].tone}>{CLUSTER_BADGE[c.predictedCluster].label}</Badge>}
        {c.origin === 'SIMULASI' && <Badge tone="warn">SIMULASI</Badge>}
        <Badge>{c.riskLevel ? `Risiko ${c.riskLevel.toLowerCase()}` : 'Risiko –'}</Badge>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div><dt className="text-text-secondary">q25</dt><dd className="tabular text-text-primary">{fmt1(c.predictedP25Hours)} jam</dd></div>
        <div><dt className="text-text-secondary">q50 (median)</dt><dd className="tabular font-semibold text-text-primary">{fmt1(c.predictedDwellHours)} jam</dd></div>
        <div><dt className="text-text-secondary">q75</dt><dd className="tabular text-text-primary">{fmt1(c.predictedP75Hours)} jam</dd></div>
        <div><dt className="text-text-secondary">q90</dt><dd className="tabular text-text-primary">{fmt1(c.predictedP90Hours)} jam</dd></div>
        <div className="col-span-2"><dt className="text-text-secondary">Interval konformal 90%</dt><dd className="tabular text-text-primary">{fmt1(c.ciLowHours)} – {fmt1(c.ciHighHours)} jam</dd></div>
        <div className="col-span-2"><dt className="text-text-secondary">Slot</dt><dd className="text-text-primary">Blok {c.assignedBlockId ?? '—'} · bay {c.bay ?? '–'} · row {c.row ?? '–'} · tier {c.tier ?? '–'}</dd></div>
      </dl>
      {/* Apa yang dimasukkan ke model. Tanpa ini angka prediksi hanya bisa dipercaya atau tidak. */}
      <details className="rounded-md border border-border-subtle">
        <summary className="cursor-pointer rounded px-2 py-2 text-xs font-semibold text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Dasar prediksi
        </summary>
        <dl className="grid grid-cols-2 gap-2 border-t border-border-subtle p-2 text-xs">
          <div><dt className="text-text-secondary">Tipe</dt><dd className="text-text-primary">{c.ctrType ? TYPE_LABEL[c.ctrType] ?? c.ctrType : 'tidak tercatat'}</dd></div>
          <div><dt className="text-text-secondary">Dokumen</dt><dd className="text-text-primary">{c.jobDelDoctype ? DOC_LABEL[c.jobDelDoctype] ?? c.jobDelDoctype : 'tidak tercatat'}</dd></div>
          <div><dt className="text-text-secondary">Lead BAPLIE→ATB</dt><dd className="tabular text-text-primary">{c.leadBaplieAtbHours != null ? `${fmt1(c.leadBaplieAtbHours)} jam` : 'tidak tercatat'}</dd></div>
          <div><dt className="text-text-secondary">Berat</dt><dd className="tabular text-text-primary">{fmt1(c.weightTon)} ton</dd></div>
        </dl>
        <p className="border-t border-border-subtle p-2 text-xs leading-relaxed text-text-secondary">
          Model memakai tipe, dokumen, lead time, berat, ukuran, jam kedatangan, bulan, hari, dan blok. Data “tidak tercatat” berasal dari manifest lama yang belum membawa fitur tersebut.
        </p>
      </details>
      {alternatives.length > 0 && (
        <div>
          <p className="text-xs font-medium text-text-primary">Blok alternatif (paling longgar)</p>
          <ul className="mt-1 space-y-1 text-xs text-text-secondary">
            {alternatives.map(([b, teu]) => (
              <li key={b} className="flex items-center gap-1">
                <MoveRight className="h-3 w-3" aria-hidden /> Blok {b} · terpakai {teu} TEU
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Yard({ selectedId, onOpenContainer }: { selectedId?: string | null; onOpenContainer: (c: ContainerRow) => void }) {
  const blocks = useBlocks();
  const [blockId, setBlockId] = useState('');

  const containers = useQuery({
    queryKey: ['containers', 'block', blockId],
    queryFn: () => api.containers({ block: blockId, limit: 500 }),
    enabled: Boolean(blockId),
  });
  const all = useQuery({ queryKey: ['containers', 'blocks-load'], queryFn: () => api.containers({ limit: 500 }) });

  // Default: blok pertama yang berisi. `blockId` baru diset setelah data blok ada, jadi klik
  // pengguna tidak pernah tertimpa.
  useEffect(() => {
    if (blockId || !blocks.data?.length) return;
    setBlockId((blocks.data.find((b) => b.currentTeu > 0) ?? blocks.data[0]).blockId);
  }, [blocks.data, blockId]);

  const containerRes = containers.data;
  const block = blocks.data?.find((b) => b.blockId === blockId);
  const rows = containerRes?.data ?? [];
  const picked = useContainer(selectedId ?? null);
  const selected = picked.data ?? rows.find((rr) => rr.id === selectedId) ?? null;

  return (
    <div className="space-y-4 md:space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-text-primary">Peta yard</h1>
        <p className="text-sm text-text-secondary">Pilih blok, lalu klik tumpukan untuk melihat detail kontainer.</p>
      </div>

      <Card title="Status blok & tren okupansi">
        {blocks.isError ? (
          <ErrorState error={blocks.error as Error} onRetry={() => void blocks.refetch()} />
        ) : blocks.isLoading ? (
          <Loading label="Memuat blok…" />
        ) : (
          <BlockMap blocks={blocks.data ?? []} activeBlock={blockId} onSelect={setBlockId} />
        )}
      </Card>

      {/* Semua aksi sekunder + detail kontainer di sini: satu toolbar per layar. */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-xs text-text-secondary">
          Blok
          <select
            value={blockId}
            onChange={(e) => setBlockId(e.target.value)}
            className="min-h-9 rounded-md border border-border-default bg-bg-raised px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {(blocks.data ?? []).map((b) => (
              <option key={b.blockId} value={b.blockId}>Blok {b.blockId}</option>
            ))}
          </select>
        </label>
        <YardLegend />
      </div>

      <div className="grid grid-cols-1 gap-4 md:gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={`Tata letak blok ${blockId || '–'}`}>
          {/* Di layar sempit detail muncul tepat setelah peta, sebelum tabel panjang. */}
          {selected && (
            <div className="mb-4 lg:hidden">
              <DetailPanel c={selected} rows={all.data?.data ?? rows} onClose={() => onOpenContainer(selected)} />
            </div>
          )}
          {!block ? (
            <Loading label="Menunggu blok…" />
          ) : containers.isError ? (
            <ErrorState error={containers.error as Error} onRetry={() => void containers.refetch()} />
          ) : containers.isLoading ? (
            <Loading label="Memuat kontainer blok…" />
          ) : (
            <>
              <p className="mb-2 text-xs text-text-secondary">
                Kapasitas {block.maxBays} bay × {block.maxRows} row × {block.maxTiers} tier · <span className="tabular">{block.currentTeu}/{block.capacityTeu}</span> TEU
              </p>
              <YardCanvas
                key={block.blockId}
                containers={rows}
                blockId={block.blockId}
                maxBays={block.maxBays}
                maxRows={block.maxRows}
                maxTiers={block.maxTiers}
                selectedId={selectedId}
                onSelect={onOpenContainer}
              />
            </>
          )}
        </Card>

        <div className="hidden lg:block">
          {selected ? (
            <DetailPanel c={selected} rows={all.data?.data ?? rows} onClose={() => onOpenContainer(selected)} />
          ) : (
            <Card title="Detail kontainer">
              <EmptyState title="Belum ada kontainer dipilih">Klik tumpukan di peta untuk melihat prediksi dan slot.</EmptyState>
            </Card>
          )}
        </div>
      </div>

      <Card title="Kontainer di blok ini">
        <RecommendationTable
          rows={rows}
          isLoading={containers.isLoading}
          error={containers.error as Error | null}
          onRetry={() => void containers.refetch()}
          onSelect={onOpenContainer}
          selectedId={selectedId}
        />
      </Card>
    </div>
  );
}
