import { Cpu, Database } from 'lucide-react';
import { useModelInfo } from '../lib/hooks';
import { Badge, Card, ErrorState, Loading, fmt1 } from './ui';

const MODEL_LABEL: Record<string, string> = {
  lightgbm: 'LightGBM',
  xgboost: 'XGBoost',
  ensemble_median: 'Ensemble LGB+MLP',
  baseline_median: 'Baseline (median global)',
};

/** Metrik model: seluruh angka berasal dari GET /api/ml/model-info. */
export function ModelCard() {
  const info = useModelInfo();

  if (info.isLoading) return <Card title={<><Cpu className="mr-2 inline h-4 w-4" aria-hidden />Model prediksi</>}><Loading /></Card>;
  if (info.isError || !info.data)
    return (
      <Card title="Model prediksi">
        <ErrorState error={info.error as Error} onRetry={() => void info.refetch()} />
        <p className="mt-2 text-[11px] text-slate-300">ML engine tidak terjangkau. Prediksi yang sudah tersimpan tetap ditampilkan.</p>
      </Card>
    );

  const m = info.data;
  const conf90 = m.conformal['90'];
  const main = m.metrics.lightgbm;

  return (
    <Card title={<><Cpu className="mr-2 inline h-4 w-4" aria-hidden />Model prediksi — varian <code>{m.variant}</code></>} actions={<Badge tone="blue">dari API</Badge>}>
      <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
        <div><dt className="text-slate-300">MAE test</dt><dd className="text-lg font-bold text-white">{fmt1(main.mae_h)} jam</dd></div>
        <div><dt className="text-slate-300">Spearman ρ</dt><dd className="text-lg font-bold text-white">{main.spearman_rho?.toFixed(4) ?? '–'}</dd></div>
        <div><dt className="text-slate-300">Akurasi ±24 jam</dt><dd className="text-lg font-bold text-white">{fmt1(main.within_24h_pct)}%</dd></div>
        <div>
          <dt className="text-slate-300">Interval konformal 90%</dt>
          <dd className="text-lg font-bold text-white">±{conf90 != null ? fmt1(conf90) : '–'} jam</dd>
        </div>
      </dl>
      <p className="mt-2 text-[11px] text-slate-300">
        Cakupan empiris interval 90%: <strong className="text-slate-100">{fmt1(m.empirical_coverage_pct?.['90'])}%</strong> (target 90%).
      </p>
      <p className="mt-2 text-[11px] text-slate-300">
        Diuji pada data periode {m.data_window.start} – {m.data_window.end} ({m.data_window.n_cases.toLocaleString('id-ID')} kasus).
        Empat model kuantil q25/q50/q75/q90 menghasilkan median dan rentang per kontainer.
      </p>
      <p className="mt-2 text-[11px] text-slate-300">
        <Database className="mr-1 inline h-3 w-3" aria-hidden />
        Klaster K-Prototypes k={m.kproto.best_k}, silhouette {m.kproto.silhouette.toFixed(4)} → label Cepat/Sedang/Lambat.
      </p>
      <details className="mt-3">
        <summary className="cursor-pointer text-[11px] font-semibold text-blue-300">Bandingkan varian</summary>
        <table className="mt-2 w-full text-left text-[11px]">
          <thead className="text-slate-300">
            <tr>
              <th scope="col" className="p-1">Model</th>
              <th scope="col" className="p-1">MAE (jam)</th>
              <th scope="col" className="p-1">ρ</th>
              <th scope="col" className="p-1">±24 jam</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(m.metrics).map(([k, v]) => (
              <tr key={k} className="border-t border-slate-800">
                <th scope="row" className="p-1 text-left font-normal text-slate-100">{MODEL_LABEL[k] ?? k}</th>
                <td className="p-1 text-slate-200">{fmt1(v.mae_h)}</td>
                <td className="p-1 text-slate-200">{v.spearman_rho?.toFixed(4) ?? '–'}</td>
                <td className="p-1 text-slate-200">{fmt1(v.within_24h_pct)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  );
}
