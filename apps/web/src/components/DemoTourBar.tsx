import { ArrowLeft, ArrowRight, Compass, X } from 'lucide-react';
import type { Tab } from '../lib/router';
import { DEMO_SCENARIOS, type DemoLaunchConfig } from './CommandDemoModal';
import { Badge, Button } from './ui';

const TALKING_POINTS: Record<string, string> = {
  'demo-build-empty':
    'Tekan Spasi atau "Putar dari Kosong" lalu ganti Manual FIFO → XGBoost → LightGBM (ISO 668: 0 tumpuk 40ft/20ft).',
  'demo-overflow-510':
    '510 kontainer riil melebihi kapasitas: kelebihan masuk Zona Antrean Overflow 3D merah & Daftar Antrean resmi.',
  'demo-ews-alerts':
    'Tunjukkan EWS Reaktif/Proyektif (75% Waspada, 85% Kritis, >100% Overflow) & tombol alokasi antrean QUEUED.',
  'demo-ml-compare':
    'Bukti 52.188 data: LightGBM unggul signifikan (Wilcoxon p < 0,001) atas XGBoost + klaster K-Prototypes & EWS.',
};

export function DemoTourBar({
  activeStepId,
  onSelectStep,
  onClose,
}: {
  activeStepId: string;
  onSelectStep: (tab: Tab, cfg?: DemoLaunchConfig, stepId?: string) => void;
  onClose: () => void;
}) {
  const idx = Math.max(
    0,
    DEMO_SCENARIOS.findIndex((s) => s.id === activeStepId),
  );
  const current = DEMO_SCENARIOS[idx] ?? DEMO_SCENARIOS[0];
  const prev = idx > 0 ? DEMO_SCENARIOS[idx - 1] : null;
  const next = idx < DEMO_SCENARIOS.length - 1 ? DEMO_SCENARIOS[idx + 1] : null;

  return (
    <div
      role="region"
      aria-label="Panduan alur demo interaktif"
      className="border-t border-accent-border/60 bg-accent-subtle/90"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-1.5 md:px-8">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-accent-text">
            <Compass className="h-3.5 w-3.5" aria-hidden />
            Tur Demo
          </span>

          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Pilih langkah demo">
            {DEMO_SCENARIOS.map((sc, i) => {
              const isActive = sc.id === current.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => onSelectStep(sc.tab, sc.workflowConfig, sc.id)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    isActive
                      ? 'border-accent-border bg-accent-solid text-text-on-accent'
                      : 'border-border-subtle bg-bg-page/70 text-text-secondary hover:border-border-strong hover:text-text-primary'
                  }`}
                >
                  <span className="font-mono">{i + 1}</span>
                  <span className="hidden lg:inline">{sc.badge}</span>
                </button>
              );
            })}
          </div>

          <p className="hidden min-w-0 flex-1 truncate text-xs text-text-secondary xl:block" title={TALKING_POINTS[current.id]}>
            <Badge tone={current.tone} className="mr-1.5">
              {current.step}
            </Badge>
            {TALKING_POINTS[current.id]}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="sm"
            disabled={!prev}
            aria-label="Langkah demo sebelumnya"
            onClick={() => prev && onSelectStep(prev.tab, prev.workflowConfig, prev.id)}
          >
            <ArrowLeft className="h-3 w-3" aria-hidden />
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!next}
            onClick={() => next && onSelectStep(next.tab, next.workflowConfig, next.id)}
          >
            <span>{next ? `Lanjut: ${next.badge}` : 'Selesai'}</span>
            {next && <ArrowRight className="h-3 w-3" aria-hidden />}
          </Button>
          <Button size="sm" variant="ghost" aria-label="Tutup panduan demo" onClick={onClose}>
            <X className="h-3.5 w-3.5" aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}
