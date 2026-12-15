import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Award, Scale, SlidersHorizontal } from 'lucide-react';
import type { EvaluationSummary } from '../../lib/types';
import { fmt1 } from '../../lib/format';
import { Badge, Card, FIELD_CLASS } from '../ui';

const VARIANT_LABEL: Record<string, string> = {
  pre_arrival_strict: 'Pre-Arrival Strict (8 fitur manifest)',
  pre_arrival: 'Pre-Arrival (+ rencana blok)',
  post_discharge: 'Post-Discharge (+ durasi bongkar)',
};

const MODEL_LABEL: Record<string, string> = {
  lightgbm: 'LightGBM (L1)',
  xgboost: 'XGBoost (L1)',
  ensemble_median: 'Ensemble LGB+XGB',
  baseline_median: 'Baseline (median)',
};

const th = 'p-2 text-left font-medium text-text-secondary';
const td = 'p-2';

function fmtPval(p: number): string {
  if (p < 1e-4) return p.toExponential(2);
  return p.toFixed(4);
}

export function ModelComparisonSection({
  data,
}: {
  data: NonNullable<EvaluationSummary['model_comparison']>;
}) {
  const variantKeys = Object.keys(data.variants);
  const [variant, setVariant] = useState(variantKeys.includes('pre_arrival_strict') ? 'pre_arrival_strict' : variantKeys[0]);
  const v = data.variants[variant];
  const stat = v.statistical_comparison;
  const lgbTest = v.test_metrics.lightgbm;
  const xgbTest = v.test_metrics.xgboost;
  const lgbCv = v.cv5.lightgbm.summary;
  const xgbCv = v.cv5.xgboost.summary;

  const shortName: Record<string, string> = {
    lightgbm: 'LightGBM',
    xgboost: 'XGBoost',
    ensemble_median: 'LGB+XGB',
    baseline_median: 'Baseline',
  };
  const barData = ['lightgbm', 'xgboost', 'ensemble_median', 'baseline_median']
    .filter((k) => v.test_metrics[k])
    .map((k) => ({
      name: shortName[k] ?? k,
      MAE: v.test_metrics[k].mae_h,
      RMSE: v.test_metrics[k].rmse_h,
    }));

  const impMap = new Map<string, { feature: string; lgb: number; xgb: number }>();
  for (const r of v.feature_importance.lightgbm) {
    impMap.set(r.feature, { feature: r.feature, lgb: r.importance_pct, xgb: 0 });
  }
  for (const r of v.feature_importance.xgboost) {
    const cur = impMap.get(r.feature) ?? { feature: r.feature, lgb: 0, xgb: 0 };
    cur.xgb = r.importance_pct;
    impMap.set(r.feature, cur);
  }
  const impRows = [...impMap.values()].sort((a, b) => b.lgb - a.lgb);

  return (
    <div className="space-y-4 md:space-y-5">
      <Card
        title={
          <span className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-accent-text" aria-hidden />
            Perbandingan Regresi: LightGBM vs XGBoost
          </span>
        }
        actions={
          <label className="flex items-center gap-2 text-xs text-text-secondary">
            Varian fitur
            <select
              value={variant}
              onChange={(e) => setVariant(e.target.value)}
              className={FIELD_CLASS}
            >
              {variantKeys.map((k) => (
                <option key={k} value={k}>
                  {VARIANT_LABEL[k] ?? k}
                </option>
              ))}
            </select>
          </label>
        }
      >
        <p className="mb-4 text-xs leading-relaxed text-text-secondary">
          Evaluasi pada split 80/20 ({v.n_train.toLocaleString('id-ID')} latih · {v.n_test.toLocaleString('id-ID')} uji, periode {data.data_window.start} – {data.data_window.end}) disertai validasi silang {data.cv_folds}-Fold CV dan uji signifikansi Wilcoxon. {v.notes}
        </p>

        <dl className="mb-5 grid grid-cols-2 gap-3 text-xs lg:grid-cols-4">
          <div className="rounded-lg border border-border-subtle bg-bg-raised p-3">
            <dt className="text-text-secondary">Selisih MAE (LGB − XGB)</dt>
            <dd className="tabular mt-1 text-lg font-semibold text-safe-text">
              {stat.delta_mae_lgb_minus_xgb_h > 0 ? '+' : ''}
              {stat.delta_mae_lgb_minus_xgb_h.toFixed(2)} jam
            </dd>
            <p className="tabular mt-0.5 text-text-secondary">
              LGB {fmt1(lgbTest.mae_h)} h vs XGB {fmt1(xgbTest.mae_h)} h
            </p>
          </div>
          <div className="rounded-lg border border-border-subtle bg-bg-raised p-3">
            <dt className="text-text-secondary">Selisih RMSE & ρ</dt>
            <dd className="tabular mt-1 text-lg font-semibold text-text-primary">
              {stat.delta_rmse_lgb_minus_xgb_h > 0 ? '+' : ''}
              {stat.delta_rmse_lgb_minus_xgb_h.toFixed(2)} jam
            </dd>
            <p className="tabular mt-0.5 text-text-secondary">
              Δρ = {stat.delta_rho_lgb_minus_xgb >= 0 ? '+' : ''}
              {stat.delta_rho_lgb_minus_xgb.toFixed(4)}
            </p>
          </div>
          <div className="rounded-lg border border-border-subtle bg-bg-raised p-3">
            <dt className="text-text-secondary">Uji Wilcoxon (p-value)</dt>
            <dd className="tabular mt-1 flex items-center gap-1.5 text-lg font-semibold text-text-primary">
              {fmtPval(stat.p_value)}
              {stat.significant_005 && <Badge tone="safe">Signifikan</Badge>}
            </dd>
            <p className="tabular mt-0.5 text-text-secondary">
              LGB unggul di {stat.lgb_win_rate_pct}% kontainer uji
            </p>
          </div>
          <div className="rounded-lg border border-border-subtle bg-bg-raised p-3">
            <dt className="text-text-secondary">5-Fold CV MAE (Mean ± SD)</dt>
            <dd className="tabular mt-1 text-lg font-semibold text-text-primary">
              {lgbCv.mae_h_mean.toFixed(2)} ± {lgbCv.mae_h_std.toFixed(2)} h
            </dd>
            <p className="tabular mt-0.5 text-text-secondary">
              XGB CV: {xgbCv.mae_h_mean.toFixed(2)} ± {xgbCv.mae_h_std.toFixed(2)} h
            </p>
          </div>
        </dl>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <h3 className="mb-2 text-xs font-semibold text-text-primary">Grafik Galat Uji: MAE & RMSE (lebih rendah = lebih baik)</h3>
            <div className="h-60 w-full rounded-lg border border-border-subtle bg-bg-raised p-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                  <CartesianGrid stroke="var(--color-border-subtle)" strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={{ fill: 'var(--color-text-secondary)', fontSize: 11 }} interval={0} />
                  <YAxis tick={{ fill: 'var(--color-text-secondary)', fontSize: 10 }} unit="h" />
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
                  <Bar dataKey="MAE" name="MAE (jam)" fill="var(--color-blue-400)" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="RMSE" name="RMSE (jam)" fill="var(--color-amber-400)" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="overflow-x-auto lg:col-span-3">
            <h3 className="mb-2 text-xs font-semibold text-text-primary">Skor Lengkap Test Set & 5-Fold Cross-Validation</h3>
            <div className="rounded-lg border border-border-subtle">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Perbandingan metrik regresi LightGBM, XGBoost, Ensemble, dan Baseline</caption>
                <thead className="bg-bg-raised">
                  <tr>
                    <th scope="col" className={th}>Algoritma</th>
                    <th scope="col" className={`${th} text-right`}>RMSE (h)</th>
                    <th scope="col" className={`${th} text-right`}>MAE (h)</th>
                    <th scope="col" className={`${th} text-right`}>WAPE</th>
                    <th scope="col" className={`${th} text-right`}>ρ</th>
                    <th scope="col" className={`${th} text-right`}>±24 h</th>
                    <th scope="col" className={`${th} text-right`}>CV 5-Fold MAE</th>
                    <th scope="col" className={`${th} text-right`}>Latih</th>
                  </tr>
                </thead>
                <tbody>
                  {(['lightgbm', 'xgboost', 'ensemble_median', 'baseline_median'] as const).map((k) => {
                    const row = v.test_metrics[k];
                    if (!row) return null;
                    const cv = k === 'lightgbm' || k === 'xgboost' ? v.cv5[k].summary : null;
                    const isWinner = k === stat.winner;
                    return (
                      <tr key={k} className={`border-t border-border-subtle ${isWinner ? 'bg-accent-subtle/40' : ''}`}>
                        <th scope="row" className={`${td} font-medium text-text-primary`}>
                          <span className="inline-flex items-center gap-1.5">
                            {MODEL_LABEL[k]}
                            {isWinner && <Badge tone="safe">Terbaik</Badge>}
                          </span>
                        </th>
                        <td className={`tabular ${td} text-right text-text-secondary`}>{row.rmse_h.toFixed(2)}</td>
                        <td className={`tabular ${td} text-right font-semibold text-text-primary`}>{row.mae_h.toFixed(2)}</td>
                        <td className={`tabular ${td} text-right text-text-secondary`}>{row.wape_pct != null ? `${row.wape_pct.toFixed(1)}%` : '–'}</td>
                        <td className={`tabular ${td} text-right text-text-secondary`}>{row.spearman_rho != null ? row.spearman_rho.toFixed(4) : '–'}</td>
                        <td className={`tabular ${td} text-right text-text-secondary`}>{row.within_24h_pct.toFixed(1)}%</td>
                        <td className={`tabular ${td} text-right text-text-secondary`}>
                          {cv ? `${cv.mae_h_mean.toFixed(2)} ± ${cv.mae_h_std.toFixed(2)}` : '–'}
                        </td>
                        <td className={`tabular ${td} text-right text-text-secondary`}>
                          {row.fit_seconds != null ? `${row.fit_seconds.toFixed(2)}s` : '–'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-text-secondary">
              Catatan evaluasi: MAPE tidak dipakai sebagai metrik utama karena kontainer dwell &lt;6 jam membuat error persentase meledak; WAPE + RMSE + MAE + Spearman ρ digunakan sebagai ukuran utama yang stabil.
            </p>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:gap-5 lg:grid-cols-2">
        <Card
          title={
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-accent-text" aria-hidden />
              Eksperimen Hyperparameter Tuning (pre_arrival_strict)
            </span>
          }
        >
          <p className="mb-3 text-xs text-text-secondary">
            Perbandingan konfigurasi bawaan (Default L2) vs kandidat hasil tuning (L1 median regression) menggunakan 5-Fold CV dan test set.
          </p>
          <div className="overflow-x-auto rounded-lg border border-border-subtle">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">Hasil eksperimen hyperparameter tuning LightGBM dan XGBoost</caption>
              <thead className="bg-bg-raised">
                <tr>
                  <th scope="col" className={th}>Model & Konfigurasi</th>
                  <th scope="col" className={`${th} text-right`}>CV5 MAE</th>
                  <th scope="col" className={`${th} text-right`}>Test MAE</th>
                  <th scope="col" className={`${th} text-right`}>Test RMSE</th>
                  <th scope="col" className={`${th} text-right`}>ρ</th>
                </tr>
              </thead>
              <tbody>
                {(['lightgbm', 'xgboost'] as const).flatMap((mKey) =>
                  (data.hyperparameter_tuning[mKey] ?? []).map((r) => (
                    <tr
                      key={`${mKey}-${r.config}`}
                      className={`border-t border-border-subtle ${r.role === 'selected' ? 'bg-accent-subtle/35' : ''}`}
                    >
                      <th scope="row" className={`${td} font-normal text-text-primary`}>
                        <span className="mr-1.5 font-semibold uppercase text-accent-text">{mKey === 'lightgbm' ? 'LGB' : 'XGB'}</span>
                        <span>{r.config}</span>
                        {r.role === 'selected' && <span className="ml-1.5"><Badge tone="accent">Dipakai</Badge></span>}
                      </th>
                      <td className={`tabular ${td} text-right text-text-secondary`}>
                        {r.cv5_mae_mean.toFixed(2)}±{r.cv5_mae_std.toFixed(2)}
                      </td>
                      <td className={`tabular ${td} text-right font-semibold text-text-primary`}>{r.test_mae_h.toFixed(2)}</td>
                      <td className={`tabular ${td} text-right text-text-secondary`}>{r.test_rmse_h.toFixed(2)}</td>
                      <td className={`tabular ${td} text-right text-text-secondary`}>{r.test_spearman_rho.toFixed(3)}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card
          title={
            <span className="flex items-center gap-2">
              <Award className="h-4 w-4 text-accent-text" aria-hidden />
              Kontribusi Fitur (Gain Importance %)
            </span>
          }
        >
          <p className="mb-3 text-xs text-text-secondary">
            Bobot kontribusi tiap fitur pada LightGBM vs XGBoost untuk varian <code className="font-mono">{variant}</code>.
          </p>
          <div className="space-y-2.5">
            {impRows.map((r) => (
              <div key={r.feature} className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-text-primary">{r.feature}</code>
                  <span className="tabular text-text-secondary">
                    LGB <strong className="text-accent-text">{r.lgb.toFixed(1)}%</strong> · XGB <strong className="text-warn-text">{r.xgb.toFixed(1)}%</strong>
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5" aria-hidden>
                  <div className="h-1.5 overflow-hidden rounded bg-bg-sunken">
                    <div className="h-full rounded bg-accent-solid" style={{ width: `${Math.min(100, r.lgb)}%` }} />
                  </div>
                  <div className="h-1.5 overflow-hidden rounded bg-bg-sunken">
                    <div className="h-full rounded bg-amber-400" style={{ width: `${Math.min(100, r.xgb)}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
