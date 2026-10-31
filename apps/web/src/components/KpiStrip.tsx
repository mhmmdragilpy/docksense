import { AlertTriangle, Layers, Package, Timer } from 'lucide-react';
import type { ContainerRow, YardBlock } from '../lib/types';
import { pct } from './ui';

function Kpi({ icon, label, value, hint }: { icon: React.ReactNode; label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="flex items-center gap-2 text-xs text-slate-400">
        {icon}
        <span>{label}</span>
      </div>
      <p className="mt-2 text-2xl font-bold text-white">{value}</p>
      {hint && <p className="mt-1 text-[11px] text-slate-400">{hint}</p>}
    </div>
  );
}

/** 4 KPI: okupansi yard, kedatangan hari ini, triage FAST/MED/SLOW, alert aktif. */
export function KpiStrip({ blocks, rows, totalContainers, alertCount }: { blocks: YardBlock[]; rows: ContainerRow[]; totalContainers: number; alertCount: number }) {
  const current = blocks.reduce((s, b) => s + b.currentTeu, 0);
  const capacity = blocks.reduce((s, b) => s + b.capacityTeu, 0);
  const triage = { FAST: 0, MEDIUM: 0, SLOW: 0 };
  for (const r of rows) if (r.predictedCluster) triage[r.predictedCluster] += 1;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Kpi
        icon={<Layers className="h-4 w-4" aria-hidden />}
        label="Okupansi yard"
        value={pct(capacity ? current / capacity : 0)}
        hint={`${current} / ${capacity} TEU`}
      />
      <Kpi
        icon={<Package className="h-4 w-4" aria-hidden />}
        label="Kontainer di yard"
        value={String(totalContainers)}
        hint={`total aktif · ${rows.length} tampil di halaman ini`}
      />
      <Kpi
        icon={<Timer className="h-4 w-4" aria-hidden />}
        label="Cepat / Sedang / Lambat"
        value={`${triage.FAST} / ${triage.MEDIUM} / ${triage.SLOW}`}
        hint="hasil triage pada halaman ini"
      />
      <Kpi
        icon={<AlertTriangle className="h-4 w-4" aria-hidden />}
        label="Peringatan aktif"
        value={String(alertCount)}
        hint="satu per blok + tingkat"
      />
    </div>
  );
}
