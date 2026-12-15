import { Anchor, Clock, Compass, RefreshCw, Search, Wifi, WifiOff } from 'lucide-react';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { useAlerts, useMlHealth, useYardQueue } from '../lib/hooks';
import { TABS, Tab } from '../lib/router';
import { Badge, Button, Kbd } from './ui';
import type { ReactNode } from 'react';

const LABELS: Record<Tab, string> = {
  dashboard: 'Dashboard',
  workflow: 'Simulasi 3D',
  yard: 'Yard',
  alerts: 'Peringatan',
  analytics: 'Analitik ML',
  reports: 'Laporan',
};

/** Jam shift 8 jam: 00–08, 08–16, 16–24. */
function shiftLabel(now = new Date()) {
  const h = now.getHours();
  const start = Math.floor(h / 8) * 8;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(start)}:00–${pad((start + 8) % 24)}:00`;
}

export function TopBar({
  tab,
  onOpenCommand,
  tourOpen,
  onToggleTour,
  children,
}: {
  tab: Tab;
  setTab: (t: Tab) => void;
  onOpenCommand: () => void;
  tourOpen: boolean;
  onToggleTour: () => void;
  children?: ReactNode;
}) {
  const qc = useQueryClient();
  const fetching = useIsFetching();
  const ml = useMlHealth();
  const alerts = useAlerts();
  const queue = useYardQueue();
  const alertCount = alerts.data?.length ?? 0;
  const queuedCount = queue.data?.totalQueued ?? 0;
  const urgentCount = alertCount + queuedCount;

  const renderTabs = (compact = false) =>
    TABS.map((t) => {
      const active = tab === t;
      return (
        <a
          key={t}
          href={`#/${t}`}
          aria-current={active ? 'page' : undefined}
          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            compact ? 'min-h-8 px-2.5' : 'min-h-9 px-2.5 lg:px-3'
          } ${
            active
              ? 'bg-accent-solid text-text-on-accent shadow-[0_1px_0_0_oklch(1_0_0/0.16)_inset]'
              : 'text-text-secondary hover:bg-bg-surface hover:text-text-primary'
          }`}
        >
          {LABELS[t]}
          {t === 'alerts' && urgentCount > 0 && (
            <span
              className={`inline-flex min-w-4 items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none ${
                active ? 'bg-bg-page/30 text-text-on-accent' : 'bg-danger-solid text-text-on-accent'
              }`}
            >
              {urgentCount}
            </span>
          )}
        </a>
      );
    });

  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-bg-page/94 backdrop-blur-md">
      {/* Baris utama: Brand + Nav Desktop (md+) + Utilitas */}
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-4 md:gap-3 md:px-8">
        <a
          href="#main"
          className="sr-only rounded px-2 py-1 text-xs font-semibold text-text-primary ring-2 ring-ring focus:not-sr-only"
        >
          Lompat ke konten
        </a>

        {/* Identitas konsol */}
        <a
          href="#/dashboard"
          className="flex shrink-0 items-center gap-2 rounded-lg py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-solid shadow-[0_1px_0_0_oklch(1_0_0/0.2)_inset]">
            <Anchor className="h-4 w-4 text-text-on-accent" aria-hidden />
          </div>
          <div>
            <p className="whitespace-nowrap text-sm font-semibold leading-tight tracking-[-0.01em] text-text-primary">
              Dock-Sense
            </p>
            <p className="hidden whitespace-nowrap text-[11px] text-text-muted lg:block">Kendali yard &amp; depo</p>
          </div>
        </a>

        {/* Navigasi desktop: seluruh 6 tab selalu muat tanpa terpotong di 1280px–1440px */}
        <nav aria-label="Navigasi utama" className="hidden min-w-0 items-center gap-1 md:flex">
          {renderTabs(false)}
        </nav>

        {/* Utilitas kanan */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenCommand}
            aria-label="Buka pencarian cepat BIC dan skenario demo (Ctrl+K)"
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border-default bg-bg-sunken px-2.5 text-xs text-text-secondary hover:border-border-strong hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Search className="h-3.5 w-3.5 text-text-muted" aria-hidden />
            <span className="hidden xl:inline">Cari / Demo</span>
            <span className="hidden sm:inline-flex">
              <Kbd>Ctrl K</Kbd>
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleTour}
            aria-pressed={tourOpen}
            title="Aktifkan/sembunyikan bar panduan presentasi 4 langkah"
            className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              tourOpen
                ? 'border-accent-border bg-accent-subtle text-accent-text'
                : 'border-border-default bg-bg-raised text-text-secondary hover:border-border-strong hover:text-text-primary'
            }`}
          >
            <Compass className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">Demo</span>
          </button>

          <span
            title="Jam shift operasional 8 jam"
            className="hidden items-center gap-1 font-mono text-[11px] text-text-muted 2xl:flex"
          >
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {shiftLabel()}
          </span>

          {ml.isError ? (
            <Badge tone="danger" dot>
              <WifiOff className="h-3 w-3" aria-hidden />
              <span className="hidden xl:inline">ML offline</span>
            </Badge>
          ) : ml.data ? (
            <Badge tone="safe" dot>
              <Wifi className="h-3 w-3" aria-hidden />
              <span className="hidden xl:inline">ML online</span>
            </Badge>
          ) : (
            <Badge dot>
              <Wifi className="h-3 w-3" aria-hidden />
              <span className="hidden xl:inline">ML…</span>
            </Badge>
          )}

          <Button
            variant="neutral"
            aria-label="Muat ulang semua data"
            title="Muat ulang semua data"
            onClick={() => void qc.invalidateQueries()}
            className="px-2.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${fetching > 0 ? 'animate-spin' : ''}`} aria-hidden />
          </Button>
        </div>
      </div>

      {/* Baris navigasi mobile (<md): semua 6 tab dapat digulir & disentuh penuh tanpa terpotong */}
      <nav
        aria-label="Navigasi utama mobile"
        className="flex items-center gap-1 overflow-x-auto border-t border-border-subtle bg-bg-sunken/70 px-3 py-1.5 md:hidden"
      >
        {renderTabs(true)}
      </nav>

      {children}
    </header>
  );
}
