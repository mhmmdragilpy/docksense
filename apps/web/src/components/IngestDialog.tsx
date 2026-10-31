import { useState } from 'react';
import { Upload } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { generateManifest, ingestManifest, type ManifestItem } from '../lib/api';
import { Badge, Button, ConfirmDialog, Modal } from './ui';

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

  const demo = useMutation({ mutationFn: (n: number) => ingestManifest(generateManifest(n)) });
  const real = useMutation({ mutationFn: (items: ManifestItem[]) => ingestManifest(items) });

  const submitDemo = (n: number) => {
    demo.mutate(n, {
      onSuccess: (r) => {
        void qc.invalidateQueries();
        onDone(
          `${r.inserted} kontainer SIMULASI masuk (${Math.round(r.mlLatencyMs)} ms)${r.unassigned ? `, ${r.unassigned} tanpa slot` : ''}. Semua bertanda SIMULASI.`,
          true,
        );
      },
      onError: (e: Error) => setError(`Gagal memasukkan data demo: ${e.message}. Periksa server lalu coba lagi.`),
    });
  };

  const submitReal = (items: ManifestItem[]) => {
    setError(null);
    real.mutate(items, {
      onSuccess: (r) => {
        void qc.invalidateQueries();
        onDone(
          r.idempotent
            ? 'Manifest ini sudah pernah diproses. Tidak ada duplikat yang ditambahkan.'
            : `${r.inserted} kontainer dari BAPLIE diproses${r.unassigned ? `, ${r.unassigned} tanpa slot` : ''}.`,
          false,
        );
      },
      onError: (e: Error) => setError(`Gagal mengirim manifest: ${e.message}. Periksa isi berkas lalu coba lagi.`),
    });
  };

  const pick = async (f: File | null) => {
    setError(null);
    setFile(f);
    setFileItems(null);
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text()) as unknown;
      const items = Array.isArray(parsed) ? parsed : (parsed as { items?: unknown }).items;
      if (!Array.isArray(items) || items.length === 0) throw new Error('Berkas harus berisi array JSON yang tidak kosong.');
      setFileItems(items as ManifestItem[]);
    } catch (e) {
      setError(`Berkas tidak bisa dibaca: ${(e as Error).message} Gunakan berkas BAPLIE dalam format JSON.`);
    }
  };

  return (
    <>
      <Modal open={open} labelledBy="ingest-title" onClose={onClose}>
        <h2 id="ingest-title" className="text-sm font-semibold text-text-primary">Masukkan manifest kedatangan</h2>
        <p className="mt-1 text-xs leading-relaxed text-text-secondary">
          Data nyata: unggah berkas BAPLIE (JSON). Data contoh lewat tombol demo dan setiap barisnya diberi tanda SIMULASI.
        </p>

        <fieldset className="mt-4 rounded-lg border border-border-subtle p-3">
          <legend className="px-1 text-xs font-semibold text-text-primary">Dari berkas BAPLIE</legend>
          <label htmlFor="manifest-file" className="text-xs text-text-secondary">
            Berkas manifest (JSON)
          </label>
          <input
            id="manifest-file"
            type="file"
            accept="application/json,.json"
            onChange={(e) => void pick(e.target.files?.[0] ?? null)}
            aria-describedby="manifest-file-help"
            className="mt-1 block w-full rounded-md text-sm text-text-secondary file:mr-3 file:min-h-9 file:cursor-pointer file:rounded-md file:border file:border-border-default file:bg-bg-raised file:px-3 file:text-sm file:font-semibold file:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <p id="manifest-file-help" className="mt-1 text-xs text-text-secondary">
            {file ? `${file.name} · ${fileItems ? `${fileItems.length} item siap dikirim` : 'tidak valid'}` : 'Array item manifest, contoh: [{"id":"…","containerNumber":"MSKU1234567",…}]'}
          </p>
          {/* Validasi saat kirim, bukan dengan menonaktifkan tombol diam-diam. */}
          <Button
            className="mt-2"
            variant="primary"
            disabled={real.isPending}
            onClick={() =>
              fileItems
                ? submitReal(fileItems)
                : setError('Pilih berkas manifest JSON yang valid dulu sebelum mengirim.')
            }
          >
            <Upload className="h-3.5 w-3.5" aria-hidden /> Kirim manifest{fileItems ? ` (${fileItems.length})` : ''}
          </Button>
          {real.isPending && <progress className="mt-2 w-full" aria-label="Progres pengiriman manifest" />}
        </fieldset>

        <fieldset className="mt-3 rounded-lg border border-warn-border bg-warn-subtle p-3">
          <legend className="flex items-center gap-2 px-1 text-xs font-semibold text-warn-text">
            Data contoh <Badge tone="warn">SIMULASI</Badge>
          </legend>
          <p className="text-xs leading-relaxed text-warn-text">
            Menyuntikkan kontainer acak agar operator bisa mencoba alur. Bukan manifest nyata; ikut memengaruhi okupansi dan peringatan. Yard saat ini {blockCount} blok.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {[50, 300].map((n) => (
              <Button key={n} disabled={demo.isPending} onClick={() => (n === 300 ? setConfirmDemo(true) : submitDemo(n))}>
                Demo {n} kontainer
              </Button>
            ))}
          </div>
          {demo.isPending && <progress className="mt-2 w-full" aria-label="Progres unggah demo" />}
        </fieldset>

        {error && (
          <p role="alert" className="mt-3 rounded-md border border-danger-border bg-danger-subtle p-2 text-xs text-danger-text">
            {error}
          </p>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={onClose}>Tutup</Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDemo}
        title="Masukkan 300 kontainer SIMULASI?"
        body="Ini bukan manifest nyata. 300 kontainer acak akan masuk ke yard dan memengaruhi okupansi serta peringatan. Semua baris bertanda SIMULASI dan bisa dibedakan di tabel."
        confirmLabel="Masukkan data demo"
        onConfirm={() => { setConfirmDemo(false); submitDemo(300); }}
        onCancel={() => setConfirmDemo(false)}
      />
    </>
  );
}
