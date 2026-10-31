import { AlertPanel } from '../components/AlertPanel';

export function Alerts() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-white">Peringatan okupansi</h1>
        <p className="text-xs text-slate-300">Satu peringatan per blok per tingkat; ditutup otomatis saat blok kembali aman.</p>
      </div>
      <AlertPanel />
    </div>
  );
}
