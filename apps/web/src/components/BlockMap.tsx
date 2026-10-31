import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import { AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import type { YardBlock } from '../lib/types';
import { useOccupancyTrend } from '../lib/hooks';
import { fmtTime, pct } from '../lib/format';

const CARD = {
  CRITICAL: 'border-danger-border bg-danger-subtle',
  WARNING: 'border-warn-border bg-warn-subtle',
  NORMAL: 'border-border-subtle bg-bg-surface',
} as const;
const BAR = { CRITICAL: 'bg-danger-solid', WARNING: 'bg-warn-text', NORMAL: 'bg-safe-text' } as const;
const TEXT = { CRITICAL: 'text-danger-text', WARNING: 'text-warn-text', NORMAL: 'text-safe-text' } as const;
const LABEL = { CRITICAL: 'Kritis', WARNING: 'Waspada', NORMAL: 'Aman' } as const;

export function Sparkline() {
  const trend = useOccupancyTrend();
  if (trend.length < 2) {
    return <p className="text-xs text-text-secondary">Tren 24 jam dikumpulkan tiap 10 menit dan butuh minimal 2 sampel. Sampel berikutnya muncul otomatis.</p>;
  }
  return (
    <div className="h-16 w-full" role="img" aria-label={`Tren okupansi rata-rata yard, ${trend.length} sampel, terakhir ${pct(trend[trend.length - 1].pct / 100)}`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={trend} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
          <YAxis domain={[0, 100]} hide />
          <Tooltip
            formatter={(v) => [`${Number(v).toFixed(1)}%`, 'Okupansi']}
            labelFormatter={(t) => fmtTime(Number(t))}
            contentStyle={{ background: 'var(--color-bg-raised)', border: '1px solid var(--color-border-default)', fontSize: 12, color: 'var(--color-text-primary)' }}
            itemStyle={{ color: 'var(--color-text-primary)' }}
          />
          <Area type="monotone" dataKey="pct" stroke="var(--color-accent-text)" fill="var(--color-accent-solid)" fillOpacity={0.25} strokeWidth={1.5} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Peta blok: status (ikon + label + warna, bukan warna saja) dan tren okupansi. */
export function BlockMap({ blocks, activeBlock, onSelect }: { blocks: YardBlock[]; activeBlock: string; onSelect: (id: string) => void }) {
  return (
    <>
      <div className="mb-4 rounded-md border border-border-subtle bg-bg-raised p-3">
        <p className="mb-1 text-xs font-medium text-text-secondary">Tren okupansi rata-rata (24 jam)</p>
        <Sparkline />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {blocks.map((b) => (
          <button
            key={b.blockId}
            onClick={() => onSelect(b.blockId)}
            aria-pressed={activeBlock === b.blockId}
            className={`rounded-lg border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${CARD[b.status]} ${
              activeBlock === b.blockId ? 'ring-2 ring-ring ring-offset-2 ring-offset-bg-surface' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-text-primary">Blok {b.blockId}</span>
              <span className={`flex items-center gap-1 whitespace-nowrap text-xs font-semibold ${TEXT[b.status]}`}>
                {b.status === 'NORMAL' ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <AlertTriangle className="h-3.5 w-3.5" aria-hidden />}
                {LABEL[b.status]}
              </span>
            </div>
            {/* Progressbar semantik: nilai + label terbaca screen reader. */}
            <div
              role="progressbar"
              aria-label={`Okupansi blok ${b.blockId}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(b.occupancyRatio * 100)}
              aria-valuetext={`${pct(b.occupancyRatio)}, batas waspada ${pct(b.warningThresholdRatio)}`}
              className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-bg-sunken"
            >
              <div className={`h-full rounded-full ${BAR[b.status]}`} style={{ width: `${Math.min(100, b.occupancyRatio * 100)}%` }} />
            </div>
            <p className="tabular mt-2 text-xs text-text-secondary">
              <span className="font-semibold text-text-primary">{pct(b.occupancyRatio)}</span> · {b.currentTeu}/{b.capacityTeu} TEU
            </p>
            <p className="text-xs text-text-secondary">
              {b.maxBays} bay × {b.maxRows} row × {b.maxTiers} tier · ambang {pct(b.warningThresholdRatio)}
            </p>
            <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-accent-text">
              {activeBlock === b.blockId ? 'Sedang ditampilkan' : <>Tampilkan <ArrowRight className="h-3 w-3" aria-hidden /></>}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
