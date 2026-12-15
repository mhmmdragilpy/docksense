import { ButtonHTMLAttributes, ReactNode, useEffect, useRef } from 'react';

type Tone = 'neutral' | 'safe' | 'warn' | 'danger' | 'accent' | 'slow';

/** Kelas standar input/select konsol DockSense: latar sunken (inset) + garis tegas + ring fokus. */
export const FIELD_CLASS =
  'min-h-9 rounded-lg border border-border-default bg-bg-sunken px-2.5 text-xs text-text-primary placeholder:text-text-muted hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-bg-surface disabled:cursor-not-allowed disabled:opacity-50';

export function Badge({
  tone = 'neutral',
  dot = false,
  children,
  className = '',
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const map: Record<Tone, string> = {
    neutral: 'border-border-default bg-bg-raised text-text-secondary',
    safe: 'border-safe-border/75 bg-safe-subtle text-safe-text',
    warn: 'border-warn-border bg-warn-subtle text-warn-text',
    danger: 'border-danger-border bg-danger-subtle text-danger-text',
    accent: 'border-accent-border bg-accent-subtle text-accent-text',
    slow: 'border-violet-900 bg-violet-950 text-violet-300',
  };
  const dotMap: Record<Tone, string> = {
    neutral: 'bg-text-muted',
    safe: 'bg-safe-text',
    warn: 'bg-warn-text',
    danger: 'bg-danger-solid',
    accent: 'bg-accent-text',
    slow: 'bg-violet-300',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 ${map[tone]} ${className}`}
    >
      {dot && <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotMap[tone]}`} />}
      {children}
    </span>
  );
}

/** Keycap pintasan keyboard agar shortcut operator terlihat langsung di antarmuka. */
export function Kbd({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={`inline-flex min-h-5 min-w-5 items-center justify-center rounded border border-border-default bg-bg-sunken px-1.5 font-mono text-[10px] font-medium text-text-secondary ${className}`}
    >
      {children}
    </kbd>
  );
}

/** Pengukur okupansi bertanda ambang EWS (75% Waspada & 85% Kritis). */
export function ThresholdMeter({
  ratio,
  warnAt = 0.75,
  critAt = 0.85,
  label,
  size = 'sm',
}: {
  ratio: number;
  warnAt?: number;
  critAt?: number;
  label: string;
  size?: 'sm' | 'md';
}) {
  const pctVal = Math.max(0, Math.min(100, ratio * 100));
  const toneClass =
    ratio >= critAt ? 'bg-danger-solid' : ratio >= warnAt ? 'bg-warn-text' : 'bg-safe-text';
  const heightClass = size === 'md' ? 'h-2.5' : 'h-1.5';

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(ratio * 100)}
      className={`relative w-full overflow-hidden rounded-full bg-bg-sunken ring-1 ring-inset ring-border-subtle ${heightClass}`}
    >
      <div
        className={`h-full w-full origin-left rounded-full transition-transform duration-200 ${toneClass}`}
        style={{ transform: `scaleX(${pctVal / 100})` }}
      />
      <span
        aria-hidden
        title={`Ambang Waspada ${Math.round(warnAt * 100)}%`}
        className="pointer-events-none absolute inset-y-0 w-px bg-warn-text/80"
        style={{ left: `${Math.min(98, warnAt * 100)}%` }}
      />
      <span
        aria-hidden
        title={`Ambang Kritis ${Math.round(critAt * 100)}%`}
        className="pointer-events-none absolute inset-y-0 w-px bg-danger-text/90"
        style={{ left: `${Math.min(99, critAt * 100)}%` }}
      />
    </div>
  );
}

export function Card({
  title,
  subtitle,
  actions,
  children,
  className = '',
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-xl border border-border-subtle bg-bg-surface p-4 shadow-[0_1px_0_0_oklch(0.97_0.005_255/0.04)_inset] md:p-5 ${className}`}
    >
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h2 className="text-sm font-semibold tracking-[-0.01em] text-text-primary">{title}</h2>
            )}
            {subtitle && <p className="mt-0.5 text-xs text-text-secondary">{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Satu aksi utama per layar memakai variant primary; sisanya neutral atau ghost. */
export function Button({
  variant = 'neutral',
  size = 'md',
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'neutral' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}) {
  const map = {
    primary:
      'bg-accent-solid text-text-on-accent shadow-[0_1px_0_0_oklch(1_0_0/0.16)_inset] hover:bg-accent-solid-hover',
    neutral:
      'border border-border-default bg-bg-raised text-text-primary hover:border-border-strong hover:bg-bg-hover',
    ghost: 'text-text-secondary hover:bg-bg-raised hover:text-text-primary',
    danger: 'bg-danger-solid text-text-on-accent hover:brightness-110',
  };
  const sizes = {
    sm: 'min-h-8 px-2.5 text-[11px] rounded-md',
    md: 'min-h-9 px-3 text-xs rounded-lg',
  };
  return (
    <button
      {...rest}
      className={`inline-flex cursor-pointer items-center justify-center gap-1.5 font-semibold disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg-surface ${sizes[size]} ${map[variant]} ${className}`}
    />
  );
}

/**
 * Dialog bawaan browser (`<dialog.showModal>`): latar inert, Escape, focus trap, dan pemulihan
 * fokus semuanya dari platform. Tidak ada overlay custom.
 */
export function Modal({
  open,
  labelledBy,
  onClose,
  wide = false,
  children,
}: {
  open: boolean;
  labelledBy: string;
  onClose: () => void;
  wide?: boolean;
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
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={`m-auto max-h-[calc(100dvh-2rem)] overflow-auto overscroll-contain rounded-xl border border-border-default bg-bg-raised p-5 text-text-primary shadow-2xl backdrop:bg-bg-overlay backdrop:backdrop-blur-[2px] ${
        wide ? 'w-[min(42rem,calc(100vw-2rem))]' : 'w-[min(34rem,calc(100vw-2rem))]'
      }`}
    >
      {children}
    </dialog>
  );
}

/** Konfirmasi untuk aksi yang tidak bisa dibatalkan; tombolnya kata kerja + objek. */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} labelledBy="confirm-title" onClose={onCancel}>
      <h3 id="confirm-title" className="text-sm font-semibold text-text-primary">
        {title}
      </h3>
      <p className="mt-2 text-xs leading-relaxed text-text-secondary">{body}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onCancel} autoFocus>
          Batal
        </Button>
        <Button variant="danger" onClick={onConfirm}>
          {confirmLabel}
        </Button>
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

/** Mode deteksi EWS: label selalu berpasangan dengan warna, bukan warna saja. */
export function DetectionBadge({ mode }: { mode: 'reactive' | 'projected' }) {
  return mode === 'projected' ? <Badge tone="accent">Proyeksi</Badge> : <Badge tone="neutral">Reaktif</Badge>;
}

export function EmptyState({
  title,
  action,
  children,
}: {
  title?: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-border-default bg-bg-sunken/50 px-5 py-7 text-center">
      {title && <p className="text-sm font-semibold text-text-primary">{title}</p>}
      {children && <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-text-secondary">{children}</p>}
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`ds-skeleton rounded-md bg-bg-raised ${className}`} />;
}

export function KpiSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Memuat ringkasan metrik" role="status">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="rounded-xl border border-border-subtle bg-bg-surface p-4">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="mt-2.5 h-7 w-28" />
          <Skeleton className="mt-3 h-1.5 w-full rounded-full" />
          <Skeleton className="mt-2 h-3 w-36" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2 rounded-lg border border-border-subtle bg-bg-sunken/40 p-3" role="status" aria-label="Memuat baris tabel">
      <Skeleton className="h-6 w-full" />
      {Array.from({ length: rows }).map((_, idx) => (
        <Skeleton key={idx} className="h-9 w-full opacity-75" />
      ))}
    </div>
  );
}

export function Loading({ label = 'Memuat data…' }: { label?: string }) {
  return (
    <div role="status" className="space-y-2.5 py-6 text-center">
      <div className="mx-auto flex max-w-xs flex-col gap-2">
        <Skeleton className="h-2.5 w-full" />
        <Skeleton className="mx-auto h-2.5 w-2/3" />
      </div>
      <p className="text-xs text-text-secondary">{label}</p>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: Error | null; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-danger-border bg-danger-subtle p-3.5 text-xs text-danger-text">
      <p className="font-medium">
        Gagal memuat data: {error?.message ?? 'tidak diketahui'}. Periksa koneksi ke server lalu coba lagi.
      </p>
      {onRetry && (
        <Button size="sm" className="mt-2.5" onClick={onRetry}>
          Coba lagi
        </Button>
      )}
    </div>
  );
}
