import { useState } from 'react';
import type { ContainerRow } from './lib/api';
import { useTab } from './lib/router';
import { TopBar } from './components/TopBar';
import { Dashboard } from './pages/Dashboard';
import { Yard } from './pages/Yard';
import { Alerts } from './pages/Alerts';
import { Reports } from './pages/Reports';

export default function App() {
  const [tab, setTab] = useTab();
  const [selected, setSelected] = useState<ContainerRow | null>(null);
  const open = (c: ContainerRow) => {
    setSelected((prev) => (prev?.id === c.id ? null : c));
    if (tab !== 'yard') setTab('yard');
  };
  const props = { selectedId: selected?.id ?? null, onOpenContainer: open };

  return (
    <div className="min-h-screen bg-slate-950 font-sans text-slate-100">
      <TopBar tab={tab} setTab={setTab} />
      <main className="mx-auto max-w-7xl space-y-5 p-4 md:p-8">
        {tab === 'dashboard' && <Dashboard {...props} />}
        {tab === 'yard' && <Yard {...props} />}
        {tab === 'alerts' && <Alerts />}
        {tab === 'reports' && <Reports />}
      </main>
    </div>
  );
}
