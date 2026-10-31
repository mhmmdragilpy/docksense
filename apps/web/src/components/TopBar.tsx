import { Anchor, Clock, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useMlHealth } from '../lib/hooks';
import { TABS, Tab } from '../lib/router';
import { Badge, Button } from './ui';
import type { ReactNode } from 'react';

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

export function TopBar({ tab, children }: { tab: Tab; setTab: (t: Tab) => void; children?: ReactNode }) {
  const qc = useQueryClient();
  const ml = useMlHealth();
  return (
    <header className="sticky top-0 z-40 h-chrome border-b border-border-subtle bg-bg-page">
      <div className="mx-auto flex h-full max-w-7xl items-center gap-3 px-4 md:px-8">
        <a href="#main" className="sr-only rounded px-2 py-1 text-xs font-semibold text-text-primary ring-2 ring-ring focus:not-sr-only">
          Lompat ke konten
        </a>
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="rounded-md bg-accent-solid p-2">
            <Anchor className="h-5 w-5 text-text-on-accent" aria-hidden />
          </div>
          <div className="hidden sm:block">
            <p className="whitespace-nowrap text-base font-semibold leading-tight text-text-primary">Dock-Sense</p>
            <p className="whitespace-nowrap text-xs text-text-secondary">Pusat kendali yard</p>
          </div>
        </div>

        <nav aria-label="Navigasi utama" className="flex min-w-0 flex-1 gap-1 overflow-x-auto px-2">
          {TABS.map((t) => (
            <a
              key={t}
              href={`#/${t}`}
              aria-current={tab === t ? 'page' : undefined}
              className={`flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-md px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                tab === t ? 'bg-accent-solid text-text-on-accent' : 'text-text-secondary hover:bg-bg-raised hover:text-text-primary'
              }`}
            >
              {LABELS[t]}
            </a>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden items-center gap-1.5 text-xs text-text-secondary sm:flex">
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {shiftLabel()}
          </span>
          {ml.isError ? (
            <Badge tone="danger"><WifiOff className="mr-1 h-3 w-3" aria-hidden />ML offline</Badge>
          ) : ml.data ? (
            <Badge tone="safe"><Wifi className="mr-1 h-3 w-3" aria-hidden />ML online</Badge>
          ) : (
            <Badge><Wifi className="mr-1 h-3 w-3" aria-hidden />ML memeriksa…</Badge>
          )}
          <Button aria-label="Muat ulang semua data" onClick={() => void qc.invalidateQueries()} className="px-2 sm:px-3">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">Muat ulang</span>
          </Button>
        </div>
      </div>
      {children}
    </header>
  );
}
