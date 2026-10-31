import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { generateManifest, ingestManifest, type ManifestItem } from '../lib/api';
import { Badge, Button, ConfirmDialog } from './ui';

export function IngestDialog({ open, onClose, onDone, blockCount }: {
  open: boolean;
  onClose: () => void;
  onDone: (msg: string, demo: boolean) => void;
  blockCount: number;
}) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [fileItems, setFileItems] = useState<ManifestItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDemo, setConfirmDemo] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const demo = useMutation({
    mutationFn: (n: number) => ingestManifest(generateManifest(n)),
  });

  const real = useMutation({
    mutationFn: (items: ManifestItem[]) => ingestManifest(items),
  });

  if (!open) return null;

  const submitDemo = (n: number) =>
    demo.mutate(n, {
      onSuccess: (r) => {
        void qc.invalidateQueries();
        onDone(
          `SIMULASI: ${r.inserted} kontainer demo dimasukkan (${Math.round(r.mlLatencyMs)} ms)${r.unassigned ? `, ${r.unassigned} tanpa slot` : ''}.`,
          true,
        );
      },
      onError: (e: Error) => setError(e.message),
    });

  const submitReal = (items: ManifestItem[]) =>
    real.mutate(items, {
      onSuccess: (r) => {
        void qc.invalidateQueries();
        onDone(
          r.idempotent
            ? 'Manifest ini sudah pernah diproses (idempoten).'
            : `BAPLIE: ${r.inserted} kontainer diproses${r.unassigned ? `, ${r.unassigned} tanpa slot` : ''}.`,
          false,
        );
      },
      onError: (e: Error) => setError(e.message),
    });

  const pick = async (f: File | null) => {
    setError(null);
    setFile(f);
    setFileItems(null);
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text()) as unknown;
      const items = Array.isArray(parsed) ? parsed : (parsed as { items?: unknown }).items;
      if (!Array.isArray(items) || items.length === 0) throw new Error('File harus berisi array manifest JSON.');
      setFileItems(items as ManifestItem[]);
    } catch (e) {
      setError(`Berkas tidak bisa dibaca: ${(e as Error).message}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4" role="dialog" aria-modal="true" aria-labelledby="ingest-title">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
        <h3 id="ingest-title" className="text-sm font-bold text-white">Masukkan manifest kedatangan</h3>
        <p className="mt-1 text-[11px] text-slate-300">Data nyata: unggah berkas BAPLIE (JSON). Data contoh: tombol DEMO — hasilnya diberi tanda SIMULASI.</p>

        <div className="mt-4 rounded-xl border border-slate-700 p-3">
          <p className="text-xs font-semibold text-slate-100">1. Berkas BAPLIE (JSON)</p>
          <input
            ref={inputRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => void pick(e.target.files?.[0] ?? null)}
            className="mt-2 block w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-100 focus-visible:outline-none"
            aria-label="Pilih berkas manifest JSON"
          />
          {file && <p className="mt-1 text-[11px] text-slate-300">{file.name} · {fileItems ? `${fileItems.length} item siap` : 'tidak valid'}</p>}
          <Button
            className="mt-2"
            variant="primary"
            disabled={!fileItems || real.isPending}
            onClick={() => fileItems && submitReal(fileItems)}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden /> Kirim manifest ({fileItems?.length ?? 0})
          </Button>
        </div>

        <div className="mt-3 rounded-xl border border-amber-800/70 bg-amber-950/30 p-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-amber-200">
            2. Data contoh <Badge tone="amber">DEMO · SIMULASI</Badge>
          </p>
          <p className="mt-1 text-[11px] text-amber-100">
            Menyuntikkan kontainer acak (bukan manifest nyata) agar operator dapat mencoba alur. Semua baris diberi
            asal <code>SIMULASI</code>. Yard saat ini {blockCount} blok.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {[50, 300].map((n) => (
              <Button key={n} variant="warn" disabled={demo.isPending} onClick={() => (n === 300 ? setConfirmDemo(true) : submitDemo(n))}>
                Demo {n} kontainer
              </Button>
            ))}
          </div>
          {demo.isPending && <progress className="mt-2 w-full" aria-label="Progres unggah demo" />}
        </div>

        {error && <p role="alert" className="mt-3 rounded-lg border border-red-800 bg-red-950/60 p-2 text-[11px] text-red-300">{error}</p>}

        <div className="mt-4 flex justify-end">
          <Button onClick={onClose}>Tutup</Button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDemo}
        title="Masukkan 300 kontainer SIMULASI?"
        body="Ini bukan manifest nyata. 300 kontainer acak akan masuk ke yard dan memengaruhi okupansi serta peringatan. Semua baris bertanda SIMULASI dan bisa dibedakan di tabel."
        confirmLabel="Ya, masukkan data demo"
        onConfirm={() => { setConfirmDemo(false); submitDemo(300); }}
        onCancel={() => setConfirmDemo(false)}
      />
    </div>
  );
}
