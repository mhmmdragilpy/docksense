import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MoveRight, X } from 'lucide-react';
import { api, type ContainerRow } from '../lib/api';
import { useBlocks } from '../lib/hooks';
import { BlockMap } from '../components/BlockMap';
import { YardCanvas, YardLegend } from '../components/YardCanvas';
import { RecommendationTable } from '../components/RecommendationTable';
import { Badge, Button, Card, EmptyState, ErrorState, Loading, fmt1 } from '../components/ui';

function DetailPanel({ c, rows, onClose }: { c: ContainerRow; rows: ContainerRow[]; onClose: () => void }) {
  const load = new Map<string, number>();
  for (const r of rows) if (r.assignedBlockId) load.set(r.assignedBlockId, (load.get(r.assignedBlockId) ?? 0) + (r.size === 40 ? 2 : 1));
  const alternatives = [...load.entries()]
    .filter(([b]) => b !== c.assignedBlockId)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 3);

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-4" role="region" aria-label={`Detail kontainer ${c.containerNumber}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono text-sm font-bold text-white">{c.containerNumber}</p>
          <p className="text-[11px] text-slate-300">{c.size} ft · {fmt1(c.weightTon)} ton · {c.status}</p>
        </div>
        <Button aria-label="Tutup detail kontainer" onClick={onClose} className="!px-2">
          <X className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">Tutup detail</span>
        </Button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Badge tone={c.predictedCluster === 'FAST' ? 'green' : c.predictedCluster === 'SLOW' ? 'purple' : 'blue'}>{c.predictedCluster ?? '–'}</Badge>
        {c.origin === 'SIMULASI' && <Badge tone="amber">SIMULASI</Badge>}
        <Badge>{c.riskLevel ?? '–'}</Badge>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
        <div><dt className="text-slate-300">q25</dt><dd className="text-slate-100">{fmt1(c.predictedP25Hours)} jam</dd></div>
        <div><dt className="text-slate-300">q50 (median)</dt><dd className="font-semibold text-white">{fmt1(c.predictedDwellHours)} jam</dd></div>
        <div><dt className="text-slate-300">q75</dt><dd className="text-slate-100">{fmt1(c.predictedP75Hours)} jam</dd></div>
        <div><dt className="text-slate-300">q90</dt><dd className="text-slate-100">{fmt1(c.predictedP90Hours)} jam</dd></div>
        <div className="col-span-2"><dt className="text-slate-300">Interval konformal</dt><dd className="text-slate-100">{fmt1(c.ciLowHours)} – {fmt1(c.ciHighHours)} jam</dd></div>
        <div className="col-span-2"><dt className="text-slate-300">Slot</dt><dd className="text-slate-100">Blok {c.assignedBlockId ?? '—'} · bay {c.bay ?? '–'} · row {c.row ?? '–'} · tier {c.tier ?? '–'}</dd></div>
      </dl>
      {alternatives.length > 0 && (
        <div className="mt-3">
          <p className="text-[11px] font-semibold text-slate-200">Blok alternatif (paling longgar)</p>
          <ul className="mt-1 space-y-1 text-[11px] text-slate-300">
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
  const selected = rows.find((rr) => rr.id === selectedId) ?? null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-white">Peta yard</h1>
        <p className="text-xs text-slate-300">Pilih blok untuk melihat tata letak, lalu klik tumpukan untuk detail kontainer.</p>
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

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title={`Tata letak blok ${blockId || '–'}`}
          actions={<YardLegend />}
        >
          {!block ? (
            <Loading label="Menunggu blok…" />
          ) : containers.isError ? (
            <ErrorState error={containers.error as Error} onRetry={() => void containers.refetch()} />
          ) : containers.isLoading ? (
            <Loading label="Memuat kontainer blok…" />
          ) : (
            <>
              <p className="mb-2 text-[11px] text-slate-300">
                Kapasitas fisik {block.maxBays} bay × {block.maxRows} row × {block.maxTiers} tier · {block.currentTeu}/{block.capacityTeu} TEU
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

        <div className="space-y-4">
          {selected ? (
            <DetailPanel c={selected} rows={all.data?.data ?? rows} onClose={() => onOpenContainer(selected)} />
          ) : (
            <Card title="Detail kontainer">
              <EmptyState>Klik tumpukan di peta untuk melihat prediksi dan slot.</EmptyState>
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
