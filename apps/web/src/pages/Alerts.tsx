import { AlertPanel } from '../components/AlertPanel';

export function Alerts() {
  return (
    <div className="space-y-4 md:space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-text-primary">Peringatan okupansi</h1>
        <p className="text-sm text-text-secondary">Satu peringatan per blok per tingkat; ditutup otomatis saat blok kembali aman.</p>
      </div>
      <AlertPanel />
    </div>
  );
}
