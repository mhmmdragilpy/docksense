import { lazy, Suspense, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Play, Sparkles } from 'lucide-react';
import { api, type CompareInput, type CompareResult } from '../../lib/api';
import { fmt1 } from '../../lib/format';
import { Badge, Button, Card, CLUSTER_BADGE, ErrorState, FIELD_CLASS, Loading } from '../ui';

const SimulatorYard3D = lazy(() =>
  import('../three/SimulatorYard3D').then((m) => ({ default: m.SimulatorYard3D })),
);

const PRESETS: Array<{ label: string; data: CompareInput }> = [
  {
    label: 'Profil Cepat (40ft · SPPB)',
    data: {
      containerNumber: 'MSKU4821901',
      size: 40,
      weightTon: 28.0,
      ctrType: 'DRY',
      jobDelDoctype: 'SPPB',
      leadBaplieAtbHours: 14,
      shippingLine: 'MSKU',
      baplieHour: 8,
      arrivalMonth: 9,
      arrivalDow: 0,
    },
  },
  {
    label: 'Profil Sedang (20ft · SPPB)',
    data: {
      containerNumber: 'CMAU3104552',
      size: 20,
      weightTon: 22.0,
      ctrType: 'DRY',
      jobDelDoctype: 'SPPB',
      leadBaplieAtbHours: 20,
      shippingLine: 'CMAU',
      baplieHour: 14,
      arrivalMonth: 9,
      arrivalDow: 2,
    },
  },
  {
    label: 'Profil Lambat (20ft · LAIN2)',
    data: {
      containerNumber: 'TCLU7742190',
      size: 20,
      weightTon: 27.4,
      ctrType: 'DRY',
      jobDelDoctype: 'LAIN2',
      leadBaplieAtbHours: 48,
      shippingLine: 'TCLU',
      baplieHour: 21,
      arrivalMonth: 8,
      arrivalDow: 5,
    },
  },
];

const field = `mt-1 w-full ${FIELD_CLASS}`;

const th = 'p-2 text-left font-medium text-text-secondary';
const td = 'p-2';

export function LiveSimulatorSection({ topLines = ['MSKU', 'CMAU', 'TCLU', 'TEMU', 'OOLU', 'OTHER'] }: { topLines?: string[] }) {
  const [form, setForm] = useState<CompareInput>(PRESETS[0].data);
  const compare = useMutation({ mutationFn: (input: CompareInput) => api.compare(input) });

  const runPreset = (p: CompareInput) => {
    setForm(p);
    compare.mutate(p);
  };

  const res: CompareResult | undefined = compare.data;

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-accent-text" aria-hidden />
          Simulator Inferensi Live: LightGBM vs XGBoost → K-Prototypes → Rekomendasi Slot
        </span>
      }
      actions={
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <Button key={p.label} onClick={() => runPreset(p.data)} disabled={compare.isPending}>
              {p.label}
            </Button>
          ))}
        </div>
      }
    >
      <p className="mb-4 text-xs leading-relaxed text-text-secondary">
        Uji satu peti kemas secara langsung untuk melihat perbandingan prediksi LightGBM vs XGBoost, perhitungan jarak ke setiap prototipe klaster K-Prototypes (Persamaan 2.9), serta simulasi penempatan slot 3D presisi ISO 668.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          compare.mutate(form);
        }}
        className="grid grid-cols-2 gap-3 rounded-lg border border-border-subtle bg-bg-raised/60 p-3 text-xs sm:grid-cols-3 lg:grid-cols-5"
      >
        <label className="text-text-secondary">
          Nomor kontainer
          <input
            value={form.containerNumber}
            onChange={(e) => setForm({ ...form, containerNumber: e.target.value })}
            className={`${field} font-mono`}
          />
        </label>
        <label className="text-text-secondary">
          Ukuran (ft)
          <select
            value={form.size}
            onChange={(e) => setForm({ ...form, size: Number(e.target.value) as 20 | 40 })}
            className={field}
          >
            <option value={20}>20 ft (1 TEU)</option>
            <option value={40}>40 ft (2 TEU)</option>
          </select>
        </label>
        <label className="text-text-secondary">
          Berat kotor (ton)
          <input
            type="number"
            step="0.5"
            min={1}
            max={60}
            value={form.weightTon}
            onChange={(e) => setForm({ ...form, weightTon: Number(e.target.value) })}
            className={`${field} tabular`}
          />
        </label>
        <label className="text-text-secondary">
          Dokumen pengeluaran
          <select
            value={form.jobDelDoctype}
            onChange={(e) => setForm({ ...form, jobDelDoctype: e.target.value as CompareInput['jobDelDoctype'] })}
            className={field}
          >
            {(['SPPB', 'BC23', 'LAIN2', 'BCF26', 'PLP', 'LELANG', 'TMBLU', 'NNMITA'] as const).map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </label>
        <label className="text-text-secondary">
          Lead BAPLIE→ATB (jam)
          <input
            type="number"
            min={0}
            max={240}
            value={form.leadBaplieAtbHours}
            onChange={(e) => setForm({ ...form, leadBaplieAtbHours: Number(e.target.value) })}
            className={`${field} tabular`}
          />
        </label>
        <label className="text-text-secondary">
          Shipping line (prefix)
          <select
            value={form.shippingLine}
            onChange={(e) => setForm({ ...form, shippingLine: e.target.value })}
            className={`${field} font-mono`}
          >
            {[...new Set([...topLines, 'OTHER'])].map((line) => (
              <option key={line} value={line}>{line}</option>
            ))}
          </select>
        </label>
        <label className="text-text-secondary">
          Jam BAPLIE (0–23)
          <input
            type="number"
            min={0}
            max={23}
            value={form.baplieHour}
            onChange={(e) => setForm({ ...form, baplieHour: Number(e.target.value) })}
            className={`${field} tabular`}
          />
        </label>
        <label className="text-text-secondary">
          Bulan kedatangan
          <select
            value={form.arrivalMonth}
            onChange={(e) => setForm({ ...form, arrivalMonth: Number(e.target.value) })}
            className={field}
          >
            <option value={8}>Agustus (8)</option>
            <option value={9}>September (9)</option>
          </select>
        </label>
        <label className="text-text-secondary">
          Hari kedatangan
          <select
            value={form.arrivalDow}
            onChange={(e) => setForm({ ...form, arrivalDow: Number(e.target.value) })}
            className={field}
          >
            {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'].map((d, i) => (
              <option key={d} value={i}>{d}</option>
            ))}
          </select>
        </label>
        <div className="flex items-end">
          <Button type="submit" variant="primary" disabled={compare.isPending} className="w-full justify-center">
            <Play className="h-3.5 w-3.5" aria-hidden />
            {compare.isPending ? 'Menghitung…' : 'Prediksi & Petakan'}
          </Button>
        </div>
      </form>

      {compare.isError && (
        <div className="mt-4">
          <ErrorState error={compare.error as Error} onRetry={() => compare.mutate(form)} />
        </div>
      )}

      {/* Viewport Digital Twin 3D ISO 668: bereaksi langsung pada input form & hasil prediksi */}
      <div className="mt-4">
        <Suspense
          fallback={
            <div className="flex h-[380px] items-center justify-center rounded-lg border border-border-subtle bg-bg-raised sm:h-[420px]">
              <Loading label="Memuat Digital Twin 3D ISO 668…" />
            </div>
          }
        >
          <SimulatorYard3D input={form} result={res} />
        </Suspense>
      </div>

      {res && (
        <div className="mt-4 space-y-4">
          {/* Hasil Prediksi Regresi & Rekomendasi Slot */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-accent-border bg-accent-subtle/40 p-3 text-xs">
              <p className="text-text-secondary">1. Prediksi Dwell Time (LightGBM vs XGBoost)</p>
              <dl className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <dt className="text-text-secondary">LightGBM q50</dt>
                  <dd className="tabular text-lg font-semibold text-text-primary">{fmt1(res.regression.lightgbm_quantile.q50_h)} jam</dd>
                </div>
                <div>
                  <dt className="text-text-secondary">XGBoost L1</dt>
                  <dd className="tabular text-lg font-semibold text-text-primary">
                    {res.regression.xgboost_median_h != null ? `${fmt1(res.regression.xgboost_median_h)} jam` : '–'}
                  </dd>
                </div>
              </dl>
              <p className="tabular mt-2 text-text-secondary">
                LGB L1: {fmt1(res.regression.lightgbm_median_h)} h · Ensemble: {fmt1(res.regression.ensemble_lgb_xgb_h)} h
                {res.regression.delta_lgb_minus_xgb_h != null && ` · Δ = ${res.regression.delta_lgb_minus_xgb_h >= 0 ? '+' : ''}${res.regression.delta_lgb_minus_xgb_h.toFixed(1)} h`}
              </p>
              <p className="tabular mt-1 text-text-secondary">
                Kuantil q25–q90: {fmt1(res.regression.lightgbm_quantile.q25_h)} – {fmt1(res.regression.lightgbm_quantile.q90_h)} h · Konformal 90%: {fmt1(res.regression.lightgbm_quantile.interval_90.low_hours)} – {fmt1(res.regression.lightgbm_quantile.interval_90.high_hours)} h
              </p>
            </div>

            {res.kproto && (
              <div className="rounded-lg border border-border-subtle bg-bg-raised p-3 text-xs">
                <p className="text-text-secondary">2. Hasil Klasterisasi K-Prototypes (Live)</p>
                <div className="mt-2 flex items-center gap-2">
                  <span className="font-mono text-lg font-semibold text-text-primary">Klaster C{res.kproto.cluster_id}</span>
                  <Badge tone={CLUSTER_BADGE[res.kproto.zone].tone}>{CLUSTER_BADGE[res.kproto.zone].label}</Badge>
                </div>
                <p className="mt-1 font-medium text-text-primary">{res.kproto.zone_label}</p>
                <p className="mt-1 leading-relaxed text-text-secondary">{res.kproto.stacking_rule}</p>
              </div>
            )}

            <div className="rounded-lg border border-safe-border bg-safe-subtle/40 p-3 text-xs">
              <p className="text-text-secondary">3. Rekomendasi Penempatan Yard</p>
              <p className="mt-2 font-mono text-lg font-semibold text-text-primary">
                Blok {res.slot_recommendation.block_id} · B{res.slot_recommendation.bay} · R{res.slot_recommendation.row} · T{res.slot_recommendation.tier}
              </p>
              <p className="mt-1 leading-relaxed text-text-secondary">{res.slot_recommendation.rationale}</p>
            </div>
          </div>

          {/* Rincian Jarak Persamaan 2.8 ke setiap Prototipe */}
          {res.kproto && (
            <div className="overflow-x-auto rounded-lg border border-border-subtle">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Perhitungan jarak kontainer ke masing-masing prototipe klaster K-Prototypes</caption>
                <thead className="bg-bg-raised">
                  <tr>
                    <th scope="col" className={th}>Prototipe Klaster</th>
                    <th scope="col" className={`${th} text-right`}>d_Euclidean (Numerik)</th>
                    <th scope="col" className={`${th} text-right`}>γ · d_Hamming (Kategorik, γ={res.kproto.gamma})</th>
                    <th scope="col" className={`${th} text-right`}>Jarak Total d(X, Q)</th>
                    <th scope="col" className={th}>Profil Prototipe</th>
                  </tr>
                </thead>
                <tbody>
                  {res.kproto.distances.map((d) => (
                    <tr key={d.cluster} className={`border-t border-border-subtle ${d.selected ? 'bg-accent-subtle/40' : ''}`}>
                      <th scope="row" className={`${td} font-medium text-text-primary`}>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="font-mono">C{d.cluster}</span>
                          <Badge tone={CLUSTER_BADGE[d.zone].tone}>{CLUSTER_BADGE[d.zone].label}</Badge>
                          {d.selected && <Badge tone="safe">Terdekat</Badge>}
                        </span>
                      </th>
                      <td className={`tabular ${td} text-right text-text-secondary`}>{d.distance_euclidean.toFixed(4)}</td>
                      <td className={`tabular ${td} text-right text-text-secondary`}>{d.distance_hamming_weighted.toFixed(4)}</td>
                      <td className={`tabular ${td} text-right font-semibold text-text-primary`}>{d.distance_total.toFixed(4)}</td>
                      <td className={`${td} text-text-secondary`}>
                        Dwell ~{fmt1(d.prototype_dwell_h)}h · {fmt1(d.prototype_weight_ton)}t · {d.prototype_doctype} · {d.prototype_shipping_line}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
