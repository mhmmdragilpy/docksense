import { lazy, Suspense } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import type { YardBlock } from '../lib/types';
import { pct } from '../lib/format';
import { ThresholdMeter } from './ui';

// recharts ~150 kB gzip: jangan masuk chunk awal.
const Sparkline = lazy(() => import('./Sparkline'));

const CARD = {
  OVERFLOW: 'border-danger-border bg-danger-subtle/80 ring-1 ring-danger-border/60',
  CRITICAL: 'border-danger-border bg-danger-subtle/75',
  WARNING: 'border-warn-border bg-warn-subtle/75',
  NORMAL: 'border-border-subtle bg-bg-sunken/70 hover:border-border-strong hover:bg-bg-raised',
} as const;
const TEXT = {
  OVERFLOW: 'text-danger-text',
  CRITICAL: 'text-danger-text',
  WARNING: 'text-warn-text',
  NORMAL: 'text-safe-text',
} as const;
const LABEL = {
  OVERFLOW: 'Overflow',
  CRITICAL: 'Kritis',
  WARNING: 'Waspada',
  NORMAL: 'Aman',
} as const;

/** Peta blok: status (ikon + label + warna, bukan warna saja) dan tren okupansi. */
export function BlockMap({ blocks, activeBlock, onSelect }: { blocks: YardBlock[]; activeBlock: string; onSelect: (id: string) => void }) {
  return (
    <>
      <div className="mb-3 rounded-lg border border-border-subtle bg-bg-sunken/80 px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-text-secondary">Tren okupansi rata-rata (24 jam)</p>
        </div>
        <div className="mt-1">
          <Suspense fallback={<p className="text-xs text-text-muted">Memuat grafik tren…</p>}>
            <Sparkline />
          </Suspense>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {blocks.map((b) => (
          <button
            key={b.blockId}
            onClick={() => onSelect(b.blockId)}
            aria-pressed={activeBlock === b.blockId}
            className={`flex cursor-pointer flex-col justify-between rounded-xl border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${CARD[b.status]} ${
              activeBlock === b.blockId ? 'ring-2 ring-ring ring-offset-2 ring-offset-bg-surface' : ''
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-semibold text-text-primary">Blok {b.blockId}</span>
                <span className={`flex items-center gap-1 whitespace-nowrap text-xs font-semibold ${TEXT[b.status]}`}>
                  {b.status === 'NORMAL' ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <AlertTriangle className="h-3.5 w-3.5" aria-hidden />}
                  {LABEL[b.status]}
                </span>
              </div>
              <div className="mt-2.5">
                <ThresholdMeter
                  ratio={b.occupancyRatio}
                  warnAt={b.warningThresholdRatio}
                  critAt={0.85}
                  label={`Okupansi blok ${b.blockId}`}
                />
              </div>
              <p className="tabular mt-2 text-xs text-text-secondary">
                <span className="font-semibold text-text-primary">{pct(b.occupancyRatio)}</span> · {b.currentTeu}/{b.capacityTeu} TEU
                {(b.queuedContainers ?? 0) > 0 && (
                  <span className="ml-1.5 font-semibold text-danger-text">+{b.queuedContainers} antre</span>
                )}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-text-muted">
                {b.maxBays}×{b.maxRows}×{b.maxTiers} · batas {pct(b.warningThresholdRatio)}
              </p>
            </div>
            <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-accent-text">
              {activeBlock === b.blockId ? 'Sedang ditampilkan' : <>Tampilkan <ArrowRight className="h-3 w-3" aria-hidden /></>}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
