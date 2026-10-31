import { Anchor, Clock, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useMlHealth } from '../lib/hooks';
import { TABS, Tab } from '../lib/router';
import { Badge, Button } from './ui';

const LABELS: Record<Tab, string> = {
  dashboard: 'Dashboard',
  yard: 'Yard',
  alerts: 'Peringatan',
  reports: 'Laporan',
};

/** Jam shift 8 jam: 00–08, 08–16, 16–24. */
function shiftLabel(now = new Date()) {
  const h = now.getHours();
  const start = Math.floor(h / 8) * 8;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Shift ${pad(start)}:00–${pad((start + 8) % 24)}:00`;
}

export function TopBar({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const qc = useQueryClient();
  const ml = useMlHealth();
  return (
    <header className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 md:px-8">
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-blue-600 p-2">
            <Anchor className="h-5 w-5 text-white" aria-hidden />
          </div>
          <div>
            <p className="text-base font-bold leading-tight text-white">Dock-Sense</p>
            <p className="text-[11px] text-slate-400">Pusat kendali yard</p>
          </div>
        </div>

        <nav aria-label="Navigasi utama" className="order-3 flex w-full gap-1 overflow-x-auto md:order-none md:w-auto md:pl-4">
          {TABS.map((t) => (
            <a
              key={t}
              href={`#/${t}`}
              onClick={() => setTab(t)}
              aria-current={tab === t ? 'page' : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                tab === t ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {LABELS[t]}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <span className="hidden items-center gap-1.5 text-[11px] text-slate-400 sm:flex">
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {shiftLabel()}
          </span>
          {ml.isError ? (
            <Badge tone="red"><WifiOff className="mr-1 h-3 w-3" aria-hidden />ML offline</Badge>
          ) : ml.data ? (
            <Badge tone="green" ><Wifi className="mr-1 h-3 w-3" aria-hidden />ML online</Badge>
          ) : (
            <Badge><Wifi className="mr-1 h-3 w-3" aria-hidden />ML memeriksa…</Badge>
          )}
          <Button aria-label="Muat ulang semua data" onClick={() => void qc.invalidateQueries()}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">Muat ulang</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
