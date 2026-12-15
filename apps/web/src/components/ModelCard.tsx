import { ArrowRight, Cpu, Database } from 'lucide-react';
import { useModelInfo } from '../lib/hooks';
import { fmt1 } from '../lib/format';
import { Badge, Card, ErrorState, Loading } from './ui';

const MODEL_LABEL: Record<string, string> = {
  lightgbm: 'LightGBM (L1)',
  xgboost: 'XGBoost (L1)',
  ensemble_median: 'Ensemble LGB+XGB',
  baseline_median: 'Baseline (median global)',
};

const th = 'p-2 text-left font-medium text-text-secondary';
const td = 'p-2';

/**
 * Metrik model: seluruh angka berasal dari GET /api/ml/model-info.
 * Perbandingan XGBoost vs LightGBM + K-Prototypes lengkap tersedia di tab Analitik ML.
 */
export function ModelCard() {
  const info = useModelInfo();

  if (info.isLoading)
    return (
      <Card title={<span className="flex items-center gap-2"><Cpu className="h-4 w-4" aria-hidden />Model prediksi</span>}>
        <Loading label="Memuat metrik model…" />
      </Card>
    );
  if (info.isError || !info.data)
    return (
      <Card title={<span className="flex items-center gap-2"><Cpu className="h-4 w-4" aria-hidden />Model prediksi</span>}>
        <ErrorState error={info.error as Error} onRetry={() => void info.refetch()} />
        <p className="mt-2 text-xs text-text-secondary">Mesin ML tidak terjangkau. Prediksi yang sudah tersimpan tetap ditampilkan.</p>
      </Card>
    );

  const m = info.data;
  const conf90 = m.conformal['90'];
  const main = m.metrics.lightgbm;
  const xgb = m.metrics.xgboost;
  const deltaMae = xgb ? main.mae_h - xgb.mae_h : null;

  return (
    <Card
      title={<span className="flex items-center gap-2"><Cpu className="h-4 w-4" aria-hidden />Model prediksi — varian <code className="font-mono text-xs">{m.variant}</code></span>}
      actions={
        <div className="flex items-center gap-2">
          <Badge tone="accent">dari API</Badge>
          <a
            href="#/analytics"
            className="inline-flex items-center gap-1 rounded text-xs font-semibold text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Analitik & K-Prototypes <ArrowRight className="h-3 w-3" aria-hidden />
          </a>
        </div>
      }
    >
      <dl className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-text-secondary">MAE LightGBM</dt>
          <dd className="tabular mt-0.5 text-xl font-semibold text-text-primary">{fmt1(main.mae_h)} jam</dd>
          {deltaMae != null && (
            <p className="tabular text-xs text-safe-text">{deltaMae.toFixed(2)} jam vs XGBoost</p>
          )}
        </div>
        <div>
          <dt className="text-text-secondary">RMSE LightGBM</dt>
          <dd className="tabular mt-0.5 text-xl font-semibold text-text-primary">{fmt1(main.rmse_h)} jam</dd>
          {xgb && <p className="tabular text-xs text-text-secondary">XGBoost {fmt1(xgb.rmse_h)} jam</p>}
        </div>
        <div>
          <dt className="text-text-secondary">Spearman ρ</dt>
          <dd className="tabular mt-0.5 text-xl font-semibold text-text-primary">{main.spearman_rho?.toFixed(4) ?? '–'}</dd>
          <p className="tabular text-xs text-text-secondary">±24 jam: {fmt1(main.within_24h_pct)}%</p>
        </div>
        <div>
          <dt className="text-text-secondary">Interval konformal 90%</dt>
          <dd className="tabular mt-0.5 text-xl font-semibold text-text-primary">±{conf90 != null ? fmt1(conf90) : '–'} jam</dd>
          <p className="tabular text-xs text-text-secondary">Cakupan {fmt1(m.empirical_coverage_pct?.['90'])}%</p>
        </div>
      </dl>

      <div className="mt-4 space-y-1 text-xs leading-relaxed text-text-secondary">
        <p>
          Diuji pada data periode <span className="tabular">{m.data_window.start} – {m.data_window.end}</span> ({m.data_window.n_cases.toLocaleString('id-ID')} kasus, split 80/20 + 5-Fold CV).
        </p>
        <p className="flex items-start gap-1">
          <Database className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          K-Prototypes k={m.kproto.best_k}, Silhouette <span className="tabular font-medium text-text-primary">{m.kproto.silhouette.toFixed(4)}</span>
          {m.kproto.gamma ? ` (γ=${m.kproto.gamma.toFixed(2)})` : ''} — memetakan kontainer ke 3 zona penumpukan (Cepat / Sedang / Lambat).
        </p>
      </div>

      <details className="mt-3 rounded-md border border-border-subtle">
        <summary className="cursor-pointer rounded px-2 py-2 text-xs font-semibold text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Ringkasan perbandingan LightGBM vs XGBoost
        </summary>
        <div className="overflow-x-auto border-t border-border-subtle p-2">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Perbandingan metrik LightGBM dan XGBoost</caption>
            <thead>
              <tr>
                <th scope="col" className={th}>Model</th>
                <th scope="col" className={`${th} text-right`}>RMSE (jam)</th>
                <th scope="col" className={`${th} text-right`}>MAE (jam)</th>
                <th scope="col" className={`${th} text-right`}>ρ</th>
                <th scope="col" className={`${th} text-right`}>±24 jam</th>
                <th scope="col" className={`${th} text-right`}>Latih</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(m.metrics).map(([k, v]) => (
                <tr key={k} className="border-t border-border-subtle">
                  <th scope="row" className={`${td} text-left font-normal text-text-primary`}>{MODEL_LABEL[k] ?? k}</th>
                  <td className={`tabular ${td} text-right text-text-secondary`}>{fmt1(v.rmse_h)}</td>
                  <td className={`tabular ${td} text-right font-medium text-text-primary`}>{fmt1(v.mae_h)}</td>
                  <td className={`tabular ${td} text-right text-text-secondary`}>{v.spearman_rho?.toFixed(4) ?? '–'}</td>
                  <td className={`tabular ${td} text-right text-text-secondary`}>{fmt1(v.within_24h_pct)}%</td>
                  <td className={`tabular ${td} text-right text-text-secondary`}>{v.fit_seconds != null ? `${v.fit_seconds.toFixed(1)} dtk` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}
