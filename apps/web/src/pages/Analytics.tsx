import { useState } from 'react';
import { Layers, Scale, ShieldAlert, Sparkles } from 'lucide-react';
import type { ContainerRow } from '../lib/api';
import { useEvaluation } from '../lib/hooks';
import { ErrorState, Loading } from '../components/ui';
import { ModelComparisonSection } from '../components/analytics/ModelComparisonSection';
import { KProtoMappingSection } from '../components/analytics/KProtoMappingSection';
import { LiveSimulatorSection } from '../components/analytics/LiveSimulatorSection';
import { EwsRehandlingSection } from '../components/analytics/EwsRehandlingSection';

type Section = 'all' | 'regression' | 'kproto' | 'simulator' | 'eval';

const SUB_TABS: Array<{ id: Section; label: string; icon: typeof Scale }> = [
  { id: 'all', label: 'Semua pilar', icon: Layers },
  { id: 'regression', label: 'XGBoost vs LightGBM', icon: Scale },
  { id: 'kproto', label: 'Klaster K-Prototypes', icon: Layers },
  { id: 'simulator', label: 'Simulator live', icon: Sparkles },
  { id: 'eval', label: 'EWS & Re-handling', icon: ShieldAlert },
];

export function Analytics({ onOpenContainer }: { onOpenContainer: (c: ContainerRow) => void }) {
  const evalQ = useEvaluation();
  const [section, setSection] = useState<Section>('all');

  if (evalQ.isLoading) {
    return <Loading label="Memuat hasil evaluasi model, K-Prototypes, EWS, dan re-handling…" />;
  }
  if (evalQ.isError || !evalQ.data) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-text-primary">Analitik model & K-Prototypes</h1>
        <ErrorState error={evalQ.error as Error} onRetry={() => void evalQ.refetch()} />
      </div>
    );
  }

  const d = evalQ.data;
  const show = (id: Exclude<Section, 'all'>) => section === 'all' || section === id;

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-text-primary">Analitik model &amp; K-Prototypes</h1>
          <p className="mt-0.5 text-sm text-text-secondary">
            Evaluasi tiga pilar Dock-Sense: komparasi XGBoost vs LightGBM, pemetaan klaster K-Prototypes, Confusion Matrix EWS, dan benchmarking re-handling.
          </p>
        </div>
        <div
          className="inline-flex flex-wrap gap-0.5 rounded-lg border border-border-default bg-bg-sunken p-0.5"
          role="group"
          aria-label="Pilih bagian analitik"
        >
          {SUB_TABS.map((t) => {
            const Icon = t.icon;
            const active = section === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSection(t.id)}
                className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? 'bg-accent-solid text-text-on-accent'
                    : 'text-text-secondary hover:bg-bg-raised hover:text-text-primary'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {show('simulator') && <LiveSimulatorSection topLines={d.kproto?.top_shipping_lines} />}

      {show('kproto') && d.kproto && (
        <KProtoMappingSection report={d.kproto} onOpenContainer={onOpenContainer} />
      )}

      {show('regression') && d.model_comparison && (
        <ModelComparisonSection data={d.model_comparison} />
      )}

      {show('eval') && <EwsRehandlingSection ews={d.ews} rehandling={d.rehandling} />}
    </div>
  );
}
