import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import type { YardBlock } from '../lib/types';
import { useOccupancyTrend } from '../lib/hooks';
import { pct } from './ui';

const tone = (s: YardBlock['status']) =>
  s === 'CRITICAL' ? 'border-red-700 bg-red-950/40' : s === 'WARNING' ? 'border-amber-700 bg-amber-950/30' : 'border-slate-800 bg-slate-900/70';
const bar = (s: YardBlock['status']) => (s === 'CRITICAL' ? 'bg-red-500' : s === 'WARNING' ? 'bg-amber-500' : 'bg-blue-500');
const text = (s: YardBlock['status']) => (s === 'CRITICAL' ? 'text-red-300' : s === 'WARNING' ? 'text-amber-300' : 'text-emerald-300');

export function Sparkline() {
  const trend = useOccupancyTrend();
  if (trend.length < 2) {
    return <p className="text-[11px] text-slate-400">Tren 24 jam dikumpulkan tiap 10 menit — butuh ≥ 2 sampel.</p>;
  }
  return (
    <div className="h-16 w-full" aria-label="Tren okupansi rata-rata yard" role="img">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={trend} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
          <YAxis domain={[0, 100]} hide />
          <Tooltip
            formatter={(v) => [`${Number(v).toFixed(1)}%`, 'Okupansi']}
            labelFormatter={(t) => new Date(Number(t)).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
            contentStyle={{ background: '#0f172a', border: '1px solid #334155', fontSize: 11 }}
          />
          <Area type="monotone" dataKey="pct" stroke="#60a5fa" fill="#1d4ed8" fillOpacity={0.25} strokeWidth={1.5} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Peta blok: status + sparkline tren okupansi. */
export function BlockMap({ blocks, activeBlock, onSelect }: { blocks: YardBlock[]; activeBlock: string; onSelect: (id: string) => void }) {
  return (
    <>
      <div className="mb-4 rounded-xl border border-slate-800 bg-slate-900/40 p-3">
        <p className="mb-1 text-[11px] font-semibold text-slate-300">Tren okupansi rata-rata (24 jam)</p>
        <Sparkline />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {blocks.map((b) => (
          <button
            key={b.blockId}
            onClick={() => onSelect(b.blockId)}
            aria-pressed={activeBlock === b.blockId}
            className={`rounded-2xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${tone(b.status)} ${
              activeBlock === b.blockId ? 'ring-2 ring-blue-500' : 'hover:border-slate-500'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-white">Blok {b.blockId}</span>
              <span className={`flex items-center gap-1 text-[11px] font-semibold ${text(b.status)}`}>
                {b.status !== 'NORMAL' && <AlertTriangle className="h-3 w-3" aria-hidden />}
                {b.status === 'NORMAL' ? 'Aman' : b.status === 'WARNING' ? 'Waspada' : 'Kritis'}
              </span>
            </div>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div className={`h-1.5 rounded-full ${bar(b.status)}`} style={{ width: `${Math.min(100, b.occupancyRatio * 100)}%` }} />
            </div>
            <p className="mt-2 text-xs text-slate-300">
              <span className="font-semibold text-white">{pct(b.occupancyRatio)}</span> · {b.currentTeu}/{b.capacityTeu} TEU
            </p>
            <p className="text-[10px] text-slate-400">
              {b.maxBays} bay × {b.maxRows} row × {b.maxTiers} tier · ambang {pct(b.warningThresholdRatio)}
            </p>
            {activeBlock !== b.blockId && (
              <span className="mt-1 inline-flex items-center gap-1 text-[10px] text-blue-300">
                Buka <ArrowRight className="h-3 w-3" aria-hidden />
              </span>
            )}
          </button>
        ))}
      </div>
    </>
  );
}
