import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import { useOccupancyTrend } from '../lib/hooks';
import { fmtTime, pct } from '../lib/format';

/** Tren okupansi 24 jam. Dimuat lazy (recharts ~150 kB gzip) dari BlockMap. */
export default function Sparkline() {
  const trend = useOccupancyTrend();
  if (trend.length < 2) {
    return <p className="text-xs text-text-secondary">Tren 24 jam dikumpulkan tiap 10 menit dan butuh minimal 2 sampel. Sampel berikutnya muncul otomatis.</p>;
  }
  const last = trend[trend.length - 1];
  return (
    <div className="h-16 w-full" role="img" aria-label={`Tren okupansi rata-rata yard, ${trend.length} sampel, terakhir ${pct(last.pct / 100)}`}>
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
