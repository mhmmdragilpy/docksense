import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Box,
  Compass,
  FileSpreadsheet,
  Keyboard,
  Layers,
  MapPin,
  Play,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { api, resolveCompanyName, type CapacityPresetMode, type ContainerRow } from '../lib/api';
import type { Tab } from '../lib/router';
import { Badge, Button, FIELD_CLASS, Kbd, Modal } from './ui';

export interface DemoLaunchConfig {
  id: string;
  presetId: string;
  capacityMode: CapacityPresetMode;
  startAtEmpty?: boolean;
}

export const DEMO_SCENARIOS: Array<{
  id: string;
  step: string;
  title: string;
  subtitle: string;
  badge: string;
  tone: 'accent' | 'danger' | 'warn' | 'safe';
  tab: Tab;
  workflowConfig?: DemoLaunchConfig;
}> = [
  {
    id: 'demo-build-empty',
    step: 'Langkah 1',
    title: 'Simulasi Susun Dari Kosong (50 Kontainer · Aman)',
    subtitle: 'Bandingkan Manual FIFO vs XGBoost vs LightGBM 1-per-1 dengan jaminan keselamatan ISO 668.',
    badge: '3D 1-per-1',
    tone: 'safe',
    tab: 'workflow',
    workflowConfig: { id: 'demo-build-empty', presetId: 'quick_50', capacityMode: 'safe', startAtEmpty: true },
  },
  {
    id: 'demo-overflow-510',
    step: 'Langkah 2',
    title: 'Uji Skala 510 Kontainer & Bukti Over-Capacity (>100%)',
    subtitle: 'Lihat kontainer tumpah ke Zona Antrean Overflow 3D merah dan Daftar Antrean nyata saat kapasitas terlampaui.',
    badge: 'Overflow 510',
    tone: 'danger',
    tab: 'workflow',
    workflowConfig: { id: 'demo-overflow-510', presetId: 'block_l_day1', capacityMode: 'overflow', startAtEmpty: false },
  },
  {
    id: 'demo-ews-alerts',
    step: 'Langkah 3',
    title: 'Peringatan Dini (EWS) Reaktif, Proyektif & Antrean',
    subtitle: 'Tunjukkan ambang Waspada 75%, Kritis 85%, Overflow >100%, serta tombol alokasi ulang antrean.',
    badge: 'EWS + Antre',
    tone: 'warn',
    tab: 'alerts',
  },
  {
    id: 'demo-ml-compare',
    step: 'Langkah 4',
    title: 'Evaluasi Ilmiah LightGBM vs XGBoost (52.188 Data)',
    subtitle: 'Uji statistik Wilcoxon, 5-Fold CV, klasterisasi K-Prototypes, dan Confusion Matrix EWS.',
    badge: 'Analitik ML',
    tone: 'accent',
    tab: 'analytics',
  },
];

const NAV_ITEMS: Array<{ tab: Tab; keyHint: string; label: string; desc: string; icon: typeof Layers }> = [
  { tab: 'dashboard', keyHint: '1', label: 'Dashboard', desc: 'KPI okupansi, blok, dan peringatan', icon: Compass },
  { tab: 'workflow', keyHint: '2', label: 'Simulasi 3D', desc: 'Manifes BAPLIE & susun 1-per-1', icon: Layers },
  { tab: 'yard', keyHint: '3', label: 'Peta Yard', desc: 'Digital Twin 3D/2D & lacak BIC', icon: Box },
  { tab: 'alerts', keyHint: '4', label: 'Peringatan', desc: 'EWS ambang kapasitas & antrean', icon: AlertTriangle },
  { tab: 'analytics', keyHint: '5', label: 'Analitik ML', desc: 'LightGBM vs XGBoost & K-Proto', icon: BarChart3 },
  { tab: 'reports', keyHint: '6', label: 'Laporan', desc: 'Ekspor CSV & relokasi antar blok', icon: FileSpreadsheet },
];

export function CommandDemoModal({
  open,
  onClose,
  onNavigate,
  onLaunchDemo,
  onOpenContainer,
  tourActive,
  onToggleTour,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: Tab) => void;
  onLaunchDemo: (tab: Tab, cfg?: DemoLaunchConfig, enableTour?: boolean) => void;
  onOpenContainer: (c: ContainerRow) => void;
  tourActive: boolean;
  onToggleTour: () => void;
}) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const trimmed = query.trim();

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const bicHits = useQuery({
    queryKey: ['cmd-bic-search', trimmed],
    queryFn: () => api.containers({ search: trimmed, limit: 6 }),
    enabled: open && trimmed.length >= 2,
  });

  const filteredNav = NAV_ITEMS.filter(
    (n) =>
      !trimmed ||
      n.label.toLowerCase().includes(trimmed.toLowerCase()) ||
      n.desc.toLowerCase().includes(trimmed.toLowerCase()),
  );

  return (
    <Modal open={open} labelledBy="cmd-demo-title" onClose={onClose} wide>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="cmd-demo-title" className="flex items-center gap-2 text-base font-semibold text-text-primary">
            <Sparkles className="h-4 w-4 text-accent-text" aria-hidden />
            Pusat Navigasi Cepat &amp; Skenario Demo
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            Lompat instan ke skenario presentasi, cari nomor kontainer BIC lintas blok, atau pindah halaman.
          </p>
        </div>
        <Button size="sm" variant="ghost" aria-label="Tutup panel navigasi cepat" onClick={onClose}>
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>

      {/* Pencarian terpadu: halaman + nomor unik BIC */}
      <div className="relative mt-3.5">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari nomor BIC (mis. MSKU, TCLU) atau nama halaman…"
          className={`${FIELD_CLASS} min-h-10 w-full pl-9 pr-14 text-sm`}
        />
        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2">
          <Kbd>Esc</Kbd>
        </span>
      </div>

      {/* Hasil pencarian BIC live lintas yard */}
      {trimmed.length >= 2 && (
        <div className="mt-3 rounded-lg border border-border-default bg-bg-sunken/80 p-2.5">
          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-text-secondary">
            <MapPin className="h-3.5 w-3.5 text-accent-text" aria-hidden />
            Kontainer di Yard ({bicHits.data?.data.length ?? 0} cocok)
          </p>
          {bicHits.isLoading ? (
            <p className="px-2 py-1.5 text-xs text-text-muted">Mencari di seluruh blok yard…</p>
          ) : (bicHits.data?.data ?? []).length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-text-muted">Tidak ditemukan nomor BIC “{trimmed}”.</p>
          ) : (
            <ul className="space-y-1">
              {(bicHits.data?.data ?? []).map((c) => {
                const code = (c.shippingLine ?? c.containerNumber.slice(0, 4)).toUpperCase();
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenContainer(c);
                        onClose();
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="min-w-0">
                        <strong className="font-mono text-text-primary">{c.containerNumber}</strong>
                        <span className="ml-2 text-text-secondary">
                          {resolveCompanyName(code, c.containerNumber)} · {c.size}ft
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-accent-text">
                        {c.status === 'QUEUED'
                          ? 'ANTREAN QUEUED'
                          : `Blok ${c.assignedBlockId ?? '—'} · B${c.bay ?? '–'}R${c.row ?? '–'}T${c.tier ?? '–'}`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* 4 Skenario Demo Terpandu (1-Klik) */}
      <div className="mt-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-text-primary">Skenario Demo Siap Pakai (1-Klik)</h3>
          <Button
            size="sm"
            variant={tourActive ? 'primary' : 'neutral'}
            onClick={() => {
              onToggleTour();
              onClose();
            }}
          >
            <Play className="h-3 w-3" aria-hidden />
            {tourActive ? 'Matikan Bar Panduan Demo' : 'Aktifkan Bar Panduan Demo'}
          </Button>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {DEMO_SCENARIOS.map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => {
                onLaunchDemo(sc.tab, sc.workflowConfig, true);
                onClose();
              }}
              className="group flex cursor-pointer flex-col justify-between rounded-lg border border-border-subtle bg-bg-surface p-3 text-left hover:border-accent-border hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold text-text-muted">{sc.step}</span>
                  <Badge tone={sc.tone}>{sc.badge}</Badge>
                </div>
                <p className="mt-1.5 text-xs font-semibold text-text-primary">{sc.title}</p>
                <p className="mt-1 text-[11px] leading-snug text-text-secondary">{sc.subtitle}</p>
              </div>
              <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-accent-text">
                Jalankan skenario <ArrowRight className="h-3 w-3" aria-hidden />
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Daftar halaman */}
      <div className="mt-4">
        <h3 className="mb-2 text-xs font-semibold text-text-primary">Halaman Aplikasi</h3>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {filteredNav.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => {
                  onNavigate(item.tab);
                  onClose();
                }}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-surface/80 px-3 py-2 text-left hover:border-border-strong hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0 text-accent-text" aria-hidden />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-text-primary">{item.label}</p>
                    <p className="truncate text-[11px] text-text-muted">{item.desc}</p>
                  </div>
                </div>
                <Kbd>{item.keyHint}</Kbd>
              </button>
            );
          })}
        </div>
      </div>

      {/* Ringkasan Pintasan Keyboard */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-[11px] text-text-muted">
        <span className="inline-flex items-center gap-1.5">
          <Keyboard className="h-3.5 w-3.5" aria-hidden />
          Pintasan global: <Kbd>Ctrl</Kbd>+<Kbd>K</Kbd> Cari/Demo · <Kbd>1</Kbd>–<Kbd>6</Kbd> Pindah Tab
        </span>
        <span>
          Di 3D: <Kbd>Space</Kbd> Putar/Jeda · <Kbd>←</Kbd>/<Kbd>→</Kbd> Langkah -1/+1
        </span>
      </div>
    </Modal>
  );
}
