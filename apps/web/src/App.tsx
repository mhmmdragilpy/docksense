import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import type { ContainerRow } from './lib/api';
import { TABS, Tab, useTab } from './lib/router';
import { TopBar } from './components/TopBar';
import { CommandDemoModal, type DemoLaunchConfig } from './components/CommandDemoModal';
import { DemoTourBar } from './components/DemoTourBar';
import { Loading } from './components/ui';
import { Dashboard } from './pages/Dashboard';
import { Yard } from './pages/Yard';
import { Alerts } from './pages/Alerts';
import { Reports } from './pages/Reports';

const Analytics = lazy(() => import('./pages/Analytics').then((m) => ({ default: m.Analytics })));
const Workflow = lazy(() => import('./pages/Workflow').then((m) => ({ default: m.Workflow })));

export interface WorkflowDemoSignal extends DemoLaunchConfig {
  nonce: number;
}

export default function App() {
  const [tab, setTab] = useTab();
  const [selected, setSelected] = useState<ContainerRow | null>(null);
  const [trackedCompany, setTrackedCompany] = useState<string | null>(null);
  const [initialYardBlock, setInitialYardBlock] = useState<string | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStepId, setTourStepId] = useState<string>('demo-build-empty');
  const [demoSignal, setDemoSignal] = useState<WorkflowDemoSignal | null>(null);

  const openContainer = useCallback(
    (c: ContainerRow) => {
      setSelected((prev) => (prev?.id === c.id ? null : c));
      if (c.assignedBlockId) setInitialYardBlock(c.assignedBlockId);
      if (tab !== 'yard') setTab('yard');
    },
    [tab, setTab],
  );

  const openCompanyInYard = useCallback(
    (shippingLine: string | null) => {
      setTrackedCompany(shippingLine);
      setTab('yard');
    },
    [setTab],
  );

  const openBlockInYard = useCallback(
    (blockId: string) => {
      setInitialYardBlock(blockId);
      setTab('yard');
    },
    [setTab],
  );

  const launchDemo = useCallback(
    (targetTab: Tab, cfg?: DemoLaunchConfig, enableTour?: boolean, stepId?: string) => {
      if (stepId) setTourStepId(stepId);
      else if (cfg?.id) setTourStepId(cfg.id);
      if (enableTour) setTourOpen(true);
      if (cfg) {
        setDemoSignal({ ...cfg, nonce: Date.now() });
      }
      setTab(targetTab);
    },
    [setTab],
  );

  // Pintasan keyboard global operator: Ctrl+K / ⌘K untuk Command Palette, angka 1–6 untuk pindah tab
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        return;
      }
      if (cmdOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      const num = Number(e.key);
      if (num >= 1 && num <= TABS.length) {
        e.preventDefault();
        setTab(TABS[num - 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cmdOpen, setTab]);

  const props = { selectedId: selected?.id ?? null, onOpenContainer: openContainer };

  return (
    <div className="min-h-dvh bg-bg-page text-text-primary">
      <TopBar
        tab={tab}
        setTab={setTab}
        onOpenCommand={() => setCmdOpen(true)}
        tourOpen={tourOpen}
        onToggleTour={() => setTourOpen((v) => !v)}
      >
        {tourOpen && (
          <DemoTourBar
            activeStepId={tourStepId}
            onSelectStep={(targetTab, cfg, stepId) => launchDemo(targetTab, cfg, true, stepId)}
            onClose={() => setTourOpen(false)}
          />
        )}
      </TopBar>

      <main
        id="main"
        tabIndex={-1}
        className="mx-auto max-w-7xl space-y-5 p-4 focus:outline-none md:space-y-6 md:px-8 md:py-6"
      >
        {tab === 'dashboard' && (
          <Dashboard
            {...props}
            onOpenBlock={openBlockInYard}
            onLaunchDemo={(targetTab, cfg, stepId) => launchDemo(targetTab, cfg, true, stepId)}
            onOpenCommand={() => setCmdOpen(true)}
          />
        )}
        {tab === 'workflow' && (
          <Suspense fallback={<Loading label="Memuat alur manifes & simulasi 3D…" />}>
            <Workflow onOpenYard={openCompanyInYard} demoSignal={demoSignal} />
          </Suspense>
        )}
        {tab === 'yard' && (
          <Yard
            {...props}
            initialBlockId={initialYardBlock}
            trackedCompany={trackedCompany}
            onTrackedCompanyChange={setTrackedCompany}
          />
        )}
        {tab === 'alerts' && <Alerts />}
        {tab === 'analytics' && (
          <Suspense fallback={<Loading label="Memuat analitik model & K-Prototypes…" />}>
            <Analytics onOpenContainer={openContainer} />
          </Suspense>
        )}
        {tab === 'reports' && <Reports />}
      </main>

      <CommandDemoModal
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onNavigate={(t) => setTab(t)}
        onLaunchDemo={(targetTab, cfg, enableTour) => launchDemo(targetTab, cfg, enableTour)}
        onOpenContainer={openContainer}
        tourActive={tourOpen}
        onToggleTour={() => setTourOpen((v) => !v)}
      />
    </div>
  );
}
