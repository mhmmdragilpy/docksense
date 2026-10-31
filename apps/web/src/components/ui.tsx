import { ButtonHTMLAttributes, ReactNode, useEffect, useRef } from 'react';

type Tone = 'neutral' | 'safe' | 'warn' | 'danger' | 'accent' | 'slow';

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  const map: Record<Tone, string> = {
    neutral: 'border-border-default bg-bg-raised text-text-secondary',
    safe: 'border-safe-border bg-safe-subtle text-safe-text',
    warn: 'border-warn-border bg-warn-subtle text-warn-text',
    danger: 'border-danger-border bg-danger-subtle text-danger-text',
    accent: 'border-accent-border bg-accent-subtle text-accent-text',
    slow: 'border-violet-950 bg-violet-950 text-violet-300',
  };
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-medium ${map[tone]}`}>
      {children}
    </span>
  );
}

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-border-subtle bg-bg-surface p-4 md:p-5 ${className}`}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-sm font-semibold text-text-primary">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Satu aksi utama per layar memakai variant primary; sisanya neutral. */
export function Button({ variant = 'neutral', className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'neutral' | 'danger' }) {
  const map = {
    primary: 'bg-accent-solid text-text-on-accent hover:bg-accent-solid-hover',
    neutral: 'border border-border-default bg-bg-raised text-text-primary hover:border-border-strong',
    danger: 'bg-danger-solid text-neutral-950 hover:brightness-110',
  };
  return (
    <button
      {...rest}
      className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg-surface ${map[variant]} ${className}`}
    />
  );
}

/**
 * Dialog bawaan browser (`<dialog.showModal>`): latar inert, Escape, focus trap, dan pemulihan
 * fokus semuanya dari platform. Tidak ada overlay custom.
 */
export function Modal({ open, labelledBy, onClose, children }: {
  open: boolean;
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-auto overscroll-contain rounded-lg border border-border-default bg-bg-raised p-5 text-text-primary shadow-xl backdrop:bg-bg-overlay"
    >
      {children}
    </dialog>
  );
}

/** Konfirmasi untuk aksi yang tidak bisa dibatalkan; tombolnya kata kerja + objek. */
export function ConfirmDialog({ open, title, body, confirmLabel, onConfirm, onCancel }: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} labelledBy="confirm-title" onClose={onCancel}>
      <h3 id="confirm-title" className="text-sm font-semibold text-text-primary">{title}</h3>
      <p className="mt-2 text-xs leading-relaxed text-text-secondary">{body}</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={onCancel} autoFocus>Batal</Button>
        <Button variant="danger" onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}

/** Kategori klaster: label bahasa manusia + warna, selalu berpasangan (bukan warna saja). */
export const CLUSTER_BADGE = {
  FAST: { tone: 'safe', label: 'Cepat' },
  MEDIUM: { tone: 'accent', label: 'Sedang' },
  SLOW: { tone: 'slow', label: 'Lambat' },
} as const;

export function EmptyState({ title, children }: { title?: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-border-default p-6 text-center">
      {title && <p className="text-sm font-medium text-text-primary">{title}</p>}
      {children && <p className="mt-1 text-xs text-text-secondary">{children}</p>}
    </div>
  );
}

export function Loading({ label = 'Memuat data…' }: { label?: string }) {
  return <p role="status" className="p-6 text-center text-xs text-text-secondary">{label}</p>;
}

export function ErrorState({ error, onRetry }: { error: Error | null; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-danger-border bg-danger-subtle p-3 text-xs text-danger-text">
      <p>Gagal memuat data: {error?.message ?? 'tidak diketahui'}. Periksa koneksi ke server lalu coba lagi.</p>
      {onRetry && <Button className="mt-2" onClick={onRetry}>Coba lagi</Button>}
    </div>
  );
}
