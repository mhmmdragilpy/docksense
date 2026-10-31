import { ButtonHTMLAttributes, ReactNode } from 'react';

export function Badge({ tone = 'slate', children }: { tone?: 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'purple'; children: ReactNode }) {
  const map = {
    slate: 'border-slate-600 bg-slate-800 text-slate-200',
    green: 'border-emerald-700 bg-emerald-950 text-emerald-300',
    amber: 'border-amber-700 bg-amber-950 text-amber-300',
    red: 'border-red-700 bg-red-950 text-red-300',
    blue: 'border-blue-700 bg-blue-950 text-blue-300',
    purple: 'border-purple-700 bg-purple-950 text-purple-300',
  };
  return <span className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${map[tone]}`}>{children}</span>;
}

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-slate-800 bg-slate-900/60 p-5 ${className}`}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-sm font-bold text-white">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Button({ variant = 'ghost', className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'warn' }) {
  const map = {
    primary: 'bg-blue-600 text-white hover:bg-blue-500 focus-visible:ring-blue-400',
    ghost: 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 focus-visible:ring-slate-400',
    danger: 'bg-red-600 text-white hover:bg-red-500 focus-visible:ring-red-400',
    warn: 'border border-amber-700 bg-amber-900/40 text-amber-200 hover:bg-amber-900/60 focus-visible:ring-amber-400',
  };
  return (
    <button
      {...rest}
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 ${map[variant]} ${className}`}
    />
  );
}

/** Konfirmasi kontekstual untuk aksi destruktif/besar. */
export function ConfirmDialog({ open, title, body, confirmLabel, onConfirm, onCancel }: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
        <h3 id="confirm-title" className="text-sm font-bold text-white">{title}</h3>
        <p className="mt-2 text-xs leading-relaxed text-slate-300">{body}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={onCancel} autoFocus>Batal</Button>
          <Button variant="danger" onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">{children}</p>;
}

export function Loading({ label = 'Memuat data…' }: { label?: string }) {
  return <p role="status" className="p-6 text-center text-xs text-slate-400">{label}</p>;
}

export function ErrorState({ error, onRetry }: { error: Error | null; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-red-800 bg-red-950/50 p-4 text-xs text-red-300">
      Gagal memuat data: {error?.message ?? 'tidak diketahui'}.
      {onRetry && <Button className="ml-3" onClick={onRetry}>Coba lagi</Button>}
    </div>
  );
}

export const fmt1 = (v: number | null | undefined) => (v == null ? '–' : v.toFixed(1));
export const pct = (v: number | null | undefined) => (v == null ? '–' : `${(v * 100).toFixed(1)}%`);
