import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  Bar,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { Boxes, Layers, MapPin } from 'lucide-react';
import { api, type ContainerRow } from '../../lib/api';
import type { KProtoReport } from '../../lib/types';
import { fmt1 } from '../../lib/format';
import { Badge, Button, Card, CLUSTER_BADGE, EmptyState, ErrorState, Loading } from '../ui';

const CLUSTER_COLORS = [
  'var(--color-green-400)',  // C0 FAST
  'var(--color-blue-400)',   // C1 MEDIUM
  'var(--color-violet-300)', // C2 SLOW
];

const th = 'p-2 text-left font-medium text-text-secondary';
const td = 'p-2';

export function KProtoMappingSection({
  report,
  onOpenContainer,
}: {
  report: KProtoReport;
  onOpenContainer: (c: ContainerRow) => void;
}) {
  const [selectedCluster, setSelectedCluster] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const PAGE = 15;
  const containers = useQuery({
    queryKey: ['containers', 'kproto', selectedCluster, offset],
    queryFn: () =>
      api.containers({
        kprotoCluster: selectedCluster ?? undefined,
        offset,
        limit: PAGE,
      }),
  });
  const pickCluster = (cid: number | null) => {
    setSelectedCluster(cid);
    setOffset(0);
  };

  const kChartData = report.k_search.map((s) => ({
    k: `k=${s.k}`,
    silhouette: s.silhouette,
    costRibuan: Number((s.cost / 1000).toFixed(1)),
    minShare: s.min_cluster_pct,
  }));

  const scatterByCluster = [0, 1, 2].map((cid) => ({
    cid,
    profile: report.clusters.find((c) => c.cluster === cid),
    points: (report.scatter_sample ?? []).filter((p) => p.cluster === cid),
  }));

  const rows = containers.data?.data ?? [];

  return (
    <div className="space-y-4 md:space-y-5">
      {/* Ablation & Metodologi K-Prototypes */}
      <Card
        title={
          <span className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-accent-text" aria-hidden />
            Klasterisasi K-Prototypes — Pemetaan Zona Rekomendasi Peti Kemas
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="accent">k = {report.best_k}</Badge>
            <Badge tone="safe">Silhouette {report.silhouette.toFixed(4)}</Badge>
            <Badge>γ = {report.gamma.toFixed(2)}</Badge>
            <Badge>ρ aktual = {report.spearman_vs_actual_dwell.toFixed(3)}</Badge>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-text-secondary">
          Sesuai Persamaan 2.9 (K-Prototypes) dan alur pemodelan Dock-Sense, K-Prototypes mengelompokkan {report.n_samples.toLocaleString('id-ID')} kontainer menggunakan gabungan fitur numerik (<code className="font-mono text-text-primary">{report.features_numeric.join(', ')}</code>) dan kategorik (<code className="font-mono text-text-primary">{report.features_categorical.join(', ')}</code>).
        </p>

        {report.ablation && (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-border-subtle bg-bg-raised p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text-secondary">Baseline: Tanpa Estimasi Dwell Time</span>
                <Badge>Ablation A</Badge>
              </div>
              <p className="tabular mt-1.5 text-text-secondary">
                Silhouette <strong className="text-text-primary">{report.ablation.without_predicted_dwell.silhouette.toFixed(4)}</strong> · Rentang median antar-klaster{' '}
                <strong className="text-text-primary">{report.ablation.without_predicted_dwell.dwell_spread_h.toFixed(1)} jam</strong> ({report.ablation.without_predicted_dwell.cluster_dwell_medians_h.map((x) => `${x}h`).join(' / ')})
              </p>
              <p className="mt-1 text-text-secondary">{report.ablation.without_predicted_dwell.note}</p>
            </div>
            <div className="rounded-lg border border-accent-border bg-accent-subtle/40 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text-primary">Dock-Sense: Dengan Estimasi Dwell Time (Aktif)</span>
                <Badge tone="safe">Ablation B · Dipakai</Badge>
              </div>
              <p className="tabular mt-1.5 text-text-primary">
                Silhouette <strong>{report.ablation.with_predicted_dwell.silhouette.toFixed(4)}</strong> · Rentang median antar-klaster{' '}
                <strong className="text-safe-text">{report.ablation.with_predicted_dwell.dwell_spread_h.toFixed(1)} jam</strong> ({report.ablation.with_predicted_dwell.cluster_dwell_medians_h.map((x) => `${x}h`).join(' / ')})
              </p>
              <p className="mt-1 text-text-secondary">{report.ablation.with_predicted_dwell.note}</p>
            </div>
          </div>
        )}

        {/* 3 Kartu Prototipe Klaster */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {report.clusters.map((c) => {
            const badge = CLUSTER_BADGE[c.zone];
            const active = selectedCluster === c.cluster;
            return (
              <div
                key={c.cluster}
                className={`flex flex-col justify-between rounded-lg border p-4 text-xs ${
                  active ? 'border-accent-border bg-bg-raised' : 'border-border-subtle bg-bg-raised/70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-text-primary">Klaster C{c.cluster}</span>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </div>
                  <p className="mt-1 font-medium text-text-primary">{c.zone_label}</p>
                  <p className="tabular mt-0.5 text-text-secondary">
                    {c.n.toLocaleString('id-ID')} kontainer ({c.share_pct}%)
                  </p>

                  <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-border-subtle pt-3">
                    <div>
                      <dt className="text-text-secondary">Prediksi dwell</dt>
                      <dd className="tabular font-semibold text-text-primary">{fmt1(c.predicted_dwell_median_h)} jam</dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">Aktual median / p90</dt>
                      <dd className="tabular text-text-primary">{fmt1(c.dwell_median_h)} / {fmt1(c.dwell_p90_h)} h</dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">Berat median</dt>
                      <dd className="tabular text-text-primary">{fmt1(c.gross_ton_median)} ton</dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">Ukuran dominan</dt>
                      <dd className="tabular text-text-primary">{Number(c.ctr_size_mode)} ft ({c.ctr_size_40_pct}% 40ft)</dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">Lead BAPLIE→ATB</dt>
                      <dd className="tabular text-text-primary">{fmt1(c.lead_h_median)} jam</dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">Modus kategorik</dt>
                      <dd className="font-mono text-text-primary">{c.top_doctype} · {c.top_shipping_line}</dd>
                    </div>
                  </dl>
                </div>

                <div className="mt-3 border-t border-border-subtle pt-3">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-text-secondary">Blok target:</span>
                    {c.recommended_blocks.map((b) => (
                      <Badge key={b} tone="accent">Blok {b}</Badge>
                    ))}
                  </div>
                  <p className="mt-1.5 leading-relaxed text-text-secondary">{c.stacking_rule}</p>
                  <Button
                    className="mt-3 w-full justify-center"
                    variant={active ? 'primary' : 'neutral'}
                    onClick={() => pickCluster(active ? null : c.cluster)}
                  >
                    <Boxes className="h-3.5 w-3.5" aria-hidden />
                    {active ? 'Tampilkan semua klaster' : `Filter kontainer C${c.cluster}`}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Grafik Silhouette + Elbow & Scatter Sebaran Klaster */}
      <div className="grid grid-cols-1 gap-4 md:gap-5 lg:grid-cols-2">
        <Card title="Evaluasi Jumlah Klaster (k = 2..6): Silhouette & Elbow Cost">
          <p className="mb-3 text-xs text-text-secondary">
            {report.selection_note}
          </p>
          <div className="h-64 w-full rounded-lg border border-border-subtle bg-bg-raised p-2">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={kChartData} margin={{ top: 8, right: 12, left: -8, bottom: 4 }}>
                <CartesianGrid stroke="var(--color-border-subtle)" strokeDasharray="3 3" />
                <XAxis dataKey="k" tick={{ fill: 'var(--color-text-secondary)', fontSize: 11 }} />
                <YAxis yAxisId="left" tick={{ fill: 'var(--color-text-secondary)', fontSize: 10 }} domain={[0, 'auto']} />
                <YAxis yAxisId="right" orientation="right" tick={{ fill: 'var(--color-text-secondary)', fontSize: 10 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--color-bg-surface)',
                    borderColor: 'var(--color-border-default)',
                    borderRadius: '0.5rem',
                    fontSize: '12px',
                    color: 'var(--color-text-primary)',
                  }}
                />
                <Legend verticalAlign="top" height={28} wrapperStyle={{ fontSize: '11px' }} />
                <Bar yAxisId="left" dataKey="silhouette" name="Silhouette Score" fill="var(--color-blue-400)" radius={[3, 3, 0, 0]} />
                <Line yAxisId="right" type="monotone" dataKey="costRibuan" name="Elbow Cost (×10³)" stroke="var(--color-amber-400)" strokeWidth={2} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 overflow-x-auto rounded-lg border border-border-subtle">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">Tabel pencarian jumlah klaster K-Prototypes</caption>
              <thead className="bg-bg-raised">
                <tr>
                  <th scope="col" className={th}>k</th>
                  <th scope="col" className={`${th} text-right`}>Silhouette</th>
                  <th scope="col" className={`${th} text-right`}>Cost</th>
                  <th scope="col" className={`${th} text-right`}>Klaster terkecil</th>
                </tr>
              </thead>
              <tbody>
                {report.k_search.map((s) => (
                  <tr key={s.k} className={`border-t border-border-subtle ${s.k === report.best_k ? 'bg-accent-subtle/40' : ''}`}>
                    <th scope="row" className={`${td} font-mono text-text-primary`}>
                      k={s.k} {s.k === report.best_k && <Badge tone="safe">Dipilih</Badge>}
                    </th>
                    <td className={`tabular ${td} text-right font-semibold text-text-primary`}>{s.silhouette.toFixed(4)}</td>
                    <td className={`tabular ${td} text-right text-text-secondary`}>{s.cost.toLocaleString('id-ID')}</td>
                    <td className={`tabular ${td} text-right text-text-secondary`}>{s.min_cluster_pct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Peta Sebaran Klaster K-Prototypes (Prediksi Dwell vs Berat)">
          <p className="mb-3 text-xs text-text-secondary">
            Sampel nyata 300 kontainer terstratifikasi dari dataset evaluasi: menunjukkan pemisahan klaster K-Prototypes menurut estimasi dwell time dan tonase.
          </p>
          <div className="h-80 w-full rounded-lg border border-border-subtle bg-bg-raised p-2">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 12, right: 16, bottom: 16, left: 0 }}>
                <CartesianGrid stroke="var(--color-border-subtle)" strokeDasharray="3 3" />
                <XAxis
                  type="number"
                  dataKey="predicted_dwell_h"
                  name="Prediksi Dwell"
                  unit="h"
                  tick={{ fill: 'var(--color-text-secondary)', fontSize: 10 }}
                  label={{ value: 'Prediksi Dwell Time (jam)', position: 'insideBottom', offset: -8, fill: 'var(--color-text-secondary)', fontSize: 11 }}
                />
                <YAxis
                  type="number"
                  dataKey="gross_ton"
                  name="Berat"
                  unit="t"
                  tick={{ fill: 'var(--color-text-secondary)', fontSize: 10 }}
                  label={{ value: 'Berat (ton)', angle: -90, position: 'insideLeft', fill: 'var(--color-text-secondary)', fontSize: 11 }}
                />
                <ZAxis type="number" dataKey="ctr_size" range={[36, 90]} name="Ukuran (ft)" />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3' }}
                  contentStyle={{
                    backgroundColor: 'var(--color-bg-surface)',
                    borderColor: 'var(--color-border-default)',
                    borderRadius: '0.5rem',
                    fontSize: '12px',
                    color: 'var(--color-text-primary)',
                  }}
                />
                <Legend verticalAlign="top" height={28} wrapperStyle={{ fontSize: '11px' }} />
                {scatterByCluster.map((g) => (
                  <Scatter
                    key={g.cid}
                    name={`C${g.cid} · ${g.profile ? CLUSTER_BADGE[g.profile.zone].label : g.cid}`}
                    data={g.points}
                    fill={CLUSTER_COLORS[g.cid] ?? 'var(--color-blue-400)'}
                    fillOpacity={0.78}
                  />
                ))}
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            Ukuran titik merepresentasikan panjang kontainer (20 ft lebih kecil, 40 ft lebih besar).
          </p>
        </Card>
      </div>

      {/* Tabel Pemetaan Kontainer Aktif di Yard per Klaster K-Prototypes */}
      <Card
        title={
          <span className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-accent-text" aria-hidden />
            Pemetaan Kontainer Aktif di Yard Menurut Klaster K-Prototypes
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter klaster K-Prototypes">
            <Button variant={selectedCluster === null ? 'primary' : 'neutral'} onClick={() => pickCluster(null)}>
              Semua
            </Button>
            {report.clusters.map((c) => (
              <Button
                key={c.cluster}
                variant={selectedCluster === c.cluster ? 'primary' : 'neutral'}
                onClick={() => pickCluster(c.cluster)}
              >
                C{c.cluster} · {CLUSTER_BADGE[c.zone].label}
              </Button>
            ))}
          </div>
        }
      >
        {containers.isLoading ? (
          <Loading label="Memuat pemetaan kontainer K-Prototypes…" />
        ) : containers.isError ? (
          <ErrorState error={containers.error as Error} onRetry={() => void containers.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Belum ada kontainer dengan klaster K-Prototypes ini">
            Unggah manifest baru di Dashboard atau pilih klaster lain untuk melihat pemetaan kontainer aktif.
          </EmptyState>
        ) : (
          <div className="max-h-96 overflow-auto rounded-lg border border-border-subtle">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">Daftar kontainer aktif beserta klaster K-Prototypes dan perbandingan prediksi LightGBM vs XGBoost</caption>
              <thead className="sticky top-0 bg-bg-raised">
                <tr>
                  <th scope="col" className={th}>Kontainer</th>
                  <th scope="col" className={th}>Fisik & Dokumen</th>
                  <th scope="col" className={th}>Klaster K-Prototypes</th>
                  <th scope="col" className={`${th} text-right`}>LightGBM q50</th>
                  <th scope="col" className={`${th} text-right`}>XGBoost</th>
                  <th scope="col" className={th}>Blok & Slot</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const kpBadge = r.kprotoZone ? CLUSTER_BADGE[r.kprotoZone] : null;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => onOpenContainer(r)}
                      className="cursor-pointer border-t border-border-subtle hover:bg-bg-raised"
                    >
                      <th scope="row" className={`${td} font-mono font-normal text-text-primary`}>
                        {r.containerNumber}
                        {r.origin === 'SIMULASI' && <span className="ml-1.5"><Badge tone="warn">SIMULASI</Badge></span>}
                      </th>
                      <td className={`${td} text-text-secondary`}>
                        {r.size} ft · {fmt1(r.weightTon)} t · {r.jobDelDoctype ?? '–'}
                      </td>
                      <td className={td}>
                        {r.kprotoCluster != null ? (
                          <Badge tone={kpBadge?.tone ?? 'accent'}>
                            C{r.kprotoCluster} · {kpBadge?.label ?? 'Terpetakan'}
                          </Badge>
                        ) : (
                          <span className="text-text-secondary">belum dipetakan</span>
                        )}
                      </td>
                      <td className={`tabular ${td} text-right font-semibold text-text-primary`}>
                        {fmt1(r.predictedDwellHours)} jam
                      </td>
                      <td className={`tabular ${td} text-right text-text-secondary`}>
                        {r.xgbPredictedDwellHours != null ? `${fmt1(r.xgbPredictedDwellHours)} jam` : '–'}
                      </td>
                      <td className={`${td} text-text-primary`}>
                        Blok {r.assignedBlockId ?? '—'}{' '}
                        <span className="text-text-secondary">
                          {r.bay != null ? `B${r.bay}·R${r.row}·T${r.tier ?? '–'}` : '(tanpa slot)'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
          <p>
            Klik baris kontainer untuk langsung membuka lokasinya di peta Yard 2D. Menampilkan {rows.length > 0 ? offset + 1 : 0}–{offset + rows.length} dari {(containers.data?.total ?? 0).toLocaleString('id-ID')} kontainer.
          </p>
          {(containers.data?.total ?? 0) > PAGE && (
            <div className="flex items-center gap-2">
              <Button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Sebelumnya</Button>
              <span className="tabular">Hal {Math.floor(offset / PAGE) + 1} / {Math.ceil((containers.data?.total ?? 0) / PAGE)}</span>
              <Button disabled={offset + PAGE >= (containers.data?.total ?? 0)} onClick={() => setOffset(offset + PAGE)}>Berikutnya</Button>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
