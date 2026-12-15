import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ShieldAlert, TrendingDown } from 'lucide-react';
import type { EvaluationSummary } from '../../lib/types';
import { Badge, Button, Card } from '../ui';

const th = 'p-2 text-left font-medium text-text-secondary';
const td = 'p-2';

function fmtDeltaPct(reductionPct: number): string {
  if (reductionPct >= 0) return `−${reductionPct.toFixed(1)}%`;
  return `+${Math.abs(reductionPct).toFixed(1)}%`;
}

export function EwsRehandlingSection({
  ews,
  rehandling,
}: {
  ews: EvaluationSummary['ews'];
  rehandling: EvaluationSummary['rehandling'];
}) {
  const [threshold, setThreshold] = useState<'WARNING' | 'CRITICAL'>('CRITICAL');
  const [horizon, setHorizon] = useState<6 | 12 | 24>(6);

  const ewsKey = `${threshold}_${horizon}h`;
  const ewsEntry = ews?.results?.[ewsKey];

  const rehandlingChart = (rehandling?.scenarios ?? []).map((s) => ({
    n: `${s.n_containers.toLocaleString('id-ID')} ctr`,
    Manual: s.static_manifest.rehandling_moves,
    'K-Proto (Fisik)': s.kproto_physical_only.rehandling_moves,
    'K-Proto (+Dwell)': s.kproto_with_dwell.rehandling_moves,
    'Triage LGB': s.quantile_triage_lgb.rehandling_moves,
  }));

  return (
    <div className="space-y-4 md:space-y-5">
      {/* Pilar 3 Proposal §3.6.3 #2: Benchmarking Re-handling */}
      {rehandling && (
        <Card
          title={
            <span className="flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-safe-text" aria-hidden />
              Benchmarking Re-handling (DES Berkapasitas Setara): Manual vs K-Prototypes vs Quantile Triage
            </span>
          }
        >
          <p className="mb-4 text-xs leading-relaxed text-text-secondary">
            Simulasi penempatan pada sampel kontainer identik ({rehandling.blocks_count} blok, {rehandling.tiers} tier). {rehandling.method_note}
          </p>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <div className="h-64 w-full rounded-lg border border-border-subtle bg-bg-raised p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rehandlingChart} margin={{ top: 8, right: 12, left: -8, bottom: 4 }}>
                    <CartesianGrid stroke="var(--color-border-subtle)" strokeDasharray="3 3" />
                    <XAxis dataKey="n" tick={{ fill: 'var(--color-text-secondary)', fontSize: 11 }} />
                    <YAxis tick={{ fill: 'var(--color-text-secondary)', fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--color-bg-surface)',
                        borderColor: 'var(--color-border-default)',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                        color: 'var(--color-text-primary)',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="Manual" fill="var(--color-red-400)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="K-Proto (Fisik)" fill="var(--color-amber-400)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="K-Proto (+Dwell)" fill="var(--color-blue-400)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Triage LGB" fill="var(--color-green-400)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="overflow-x-auto lg:col-span-3">
              <div className="rounded-lg border border-border-subtle">
                <table className="w-full text-left text-xs">
                  <caption className="sr-only">Perbandingan jumlah gerakan re-handling antar strategi penataan</caption>
                  <thead className="bg-bg-raised">
                    <tr>
                      <th scope="col" className={th}>Beban</th>
                      <th scope="col" className={`${th} text-right`}>Manual (Static)</th>
                      <th scope="col" className={`${th} text-right`}>K-Proto Fisik</th>
                      <th scope="col" className={`${th} text-right`}>K-Proto (+Dwell)</th>
                      <th scope="col" className={`${th} text-right`}>Triage LGB</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rehandling.scenarios.map((s) => (
                      <tr key={s.n_containers} className="border-t border-border-subtle">
                        <th scope="row" className={`${td} font-mono text-text-primary`}>
                          {s.n_containers.toLocaleString('id-ID')}
                          {s.peak_yor_pct != null && (
                            <span className="block font-sans text-[10px] font-normal text-text-secondary">
                              YOR {s.peak_yor_pct.toFixed(0)}%
                            </span>
                          )}
                        </th>
                        <td className={`tabular ${td} text-right text-danger-text`}>
                          {s.static_manifest.rehandling_moves.toLocaleString('id-ID')}
                          <span className="block text-text-secondary">{s.static_manifest.rehandling_per_container}/ctr</span>
                        </td>
                        <td className={`tabular ${td} text-right text-text-primary`}>
                          {s.kproto_physical_only.rehandling_moves.toLocaleString('id-ID')}
                          <span className={`block ${s.kproto_physical_only.reduction_vs_static_pct >= 0 ? 'text-warn-text' : 'text-danger-text'}`}>
                            {fmtDeltaPct(s.kproto_physical_only.reduction_vs_static_pct)}
                          </span>
                        </td>
                        <td className={`tabular ${td} text-right font-semibold text-text-primary`}>
                          {s.kproto_with_dwell.rehandling_moves.toLocaleString('id-ID')}
                          <span className="block text-accent-text">
                            {fmtDeltaPct(s.kproto_with_dwell.reduction_vs_static_pct)}
                          </span>
                        </td>
                        <td className={`tabular ${td} text-right font-semibold text-text-primary`}>
                          {s.quantile_triage_lgb.rehandling_moves.toLocaleString('id-ID')}
                          <span className="block text-safe-text">
                            {fmtDeltaPct(s.quantile_triage_lgb.reduction_vs_static_pct)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-text-secondary">
                Simulasi kejadian diskrit (DES) 5 jendela berkapasitas identik membuktikan integrasi estimasi dwell time ke K-Prototypes menurunkan re-handling dibanding penempatan manual maupun K-Prototypes fisik murni.
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Pilar 2 Proposal §3.6.2: Confusion Matrix EWS */}
      {ews && ewsEntry && (
        <Card
          title={
            <span className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-warn-text" aria-hidden />
              Evaluasi Sistem Peringatan Dini (EWS): Confusion Matrix
            </span>
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1" role="group" aria-label="Pilih ambang EWS">
                {(['WARNING', 'CRITICAL'] as const).map((t) => (
                  <Button key={t} variant={threshold === t ? 'primary' : 'neutral'} onClick={() => setThreshold(t)}>
                    {t === 'WARNING' ? 'Waspada 75%' : 'Kritis 85%'}
                  </Button>
                ))}
              </div>
              <div className="flex gap-1" role="group" aria-label="Pilih horizon EWS">
                {([6, 12, 24] as const).map((h) => (
                  <Button key={h} variant={horizon === h ? 'primary' : 'neutral'} onClick={() => setHorizon(h)}>
                    H={h}j
                  </Button>
                ))}
              </div>
            </div>
          }
        >
          <p className="mb-4 text-xs leading-relaxed text-text-secondary">
            Evaluasi deret waktu 1-jam pada 11 blok aktif ({ews.window.start.slice(0, 10)} – {ews.window.end.slice(0, 10)}, {ewsEntry.steps.toLocaleString('id-ID')} langkah evaluasi). Membandingkan <strong>EWS Reaktif (aktif di produksi)</strong> vs <strong>EWS Proyektif Survival</strong>.
          </p>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Matriks 2x2 Reaktif vs Proyektif */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                { title: 'EWS Reaktif (Aktif di Produksi)', m: ewsEntry.baseline_now, badge: 'Dipakai' as const },
                { title: 'EWS Proyektif (Pratinjau)', m: ewsEntry.ews, badge: 'Eksperimen' as const },
              ].map((item) => (
                <div key={item.title} className="rounded-lg border border-border-subtle bg-bg-raised p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-text-primary">{item.title}</span>
                    <Badge tone={item.badge === 'Dipakai' ? 'safe' : 'neutral'}>{item.badge}</Badge>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-center">
                    <div className="rounded border border-safe-border bg-safe-subtle/50 p-2">
                      <span className="block text-text-secondary">TP (Benar Bahaya)</span>
                      <span className="tabular text-base font-semibold text-safe-text">{item.m.TP.toLocaleString('id-ID')}</span>
                    </div>
                    <div className="rounded border border-warn-border bg-warn-subtle/50 p-2">
                      <span className="block text-text-secondary">FP (False Alarm)</span>
                      <span className="tabular text-base font-semibold text-warn-text">{item.m.FP.toLocaleString('id-ID')}</span>
                    </div>
                    <div className="rounded border border-danger-border bg-danger-subtle/50 p-2">
                      <span className="block text-text-secondary">FN (Luput)</span>
                      <span className="tabular text-base font-semibold text-danger-text">{item.m.FN.toLocaleString('id-ID')}</span>
                    </div>
                    <div className="rounded border border-border-subtle bg-bg-surface p-2">
                      <span className="block text-text-secondary">TN (Benar Aman)</span>
                      <span className="tabular text-base font-semibold text-text-primary">{item.m.TN.toLocaleString('id-ID')}</span>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-border-subtle pt-2 text-center">
                    <div>
                      <dt className="text-text-secondary">Precision</dt>
                      <dd className="tabular font-semibold text-text-primary">{item.m.precision.toFixed(3)}</dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">Recall</dt>
                      <dd className="tabular font-semibold text-text-primary">{item.m.recall.toFixed(3)}</dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">F1-Score</dt>
                      <dd className="tabular font-semibold text-accent-text">{item.m.f1.toFixed(3)}</dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>

            {/* Ringkasan semua horizon */}
            <div className="space-y-3">
              <div className="overflow-x-auto rounded-lg border border-border-subtle">
                <table className="w-full text-left text-xs">
                  <caption className="sr-only">Perbandingan F1, Precision, dan Recall EWS pada semua horizon</caption>
                  <thead className="bg-bg-raised">
                    <tr>
                      <th scope="col" className={th}>Skenario</th>
                      <th scope="col" className={`${th} text-right`}>Reaktif P / R / F1</th>
                      <th scope="col" className={`${th} text-right`}>Proyektif P / R / F1</th>
                    </tr>
                  </thead>
                  <tbody>
                    {['WARNING_6h', 'WARNING_12h', 'WARNING_24h', 'CRITICAL_6h', 'CRITICAL_12h', 'CRITICAL_24h'].map((k) => {
                      const e = ews.results[k];
                      if (!e) return null;
                      return (
                        <tr key={k} className={`border-t border-border-subtle ${k === ewsKey ? 'bg-accent-subtle/40' : ''}`}>
                          <th scope="row" className={`${td} font-mono text-text-primary`}>{k}</th>
                          <td className={`tabular ${td} text-right font-semibold text-safe-text`}>
                            {e.baseline_now.precision.toFixed(2)} / {e.baseline_now.recall.toFixed(2)} / {e.baseline_now.f1.toFixed(2)}
                          </td>
                          <td className={`tabular ${td} text-right text-text-secondary`}>
                            {e.ews.precision.toFixed(2)} / {e.ews.recall.toFixed(2)} / {e.ews.f1.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="rounded-lg border border-border-subtle bg-bg-raised p-3 text-xs leading-relaxed text-text-secondary">
                <strong className="text-text-primary">Temuan ilmiah (§7):</strong> Tanpa data jadwal kedatangan kapal (BAPLIE per kontainer), EWS reaktif mencapai Precision 1,00 dan F1 0,58–0,87 (0 false alarm), sedangkan EWS proyektif menghasilkan banyak FP (F1 0,28–0,48). Karena itu alert otomatis tetap memakai mode reaktif, sementara proyeksi disediakan sebagai pratinjau read-only di tab Peringatan.
              </p>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
