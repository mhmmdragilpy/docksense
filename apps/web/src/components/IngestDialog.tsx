import { useState } from 'react';
import { ArrowRight, Upload } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { generateManifest, ingestManifest, parseManifestText, type ManifestItem } from '../lib/api';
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
          `${r.inserted} kontainer SIMULASI masuk (${Math.round(r.mlLatencyMs)} ms)${r.unassigned ? `, ${r.unassigned} masuk Daftar Antrean Overflow (QUEUED)` : ''}. EWS otomatis diperbarui.`,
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
            : `${r.inserted} kontainer dari BAPLIE diproses${r.unassigned ? `, ${r.unassigned} masuk Daftar Antrean Overflow (QUEUED)` : ''}. EWS otomatis diperbarui.`,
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
      const items = parseManifestText(f.name, await f.text());
      setFileItems(items);
    } catch (e) {
      setError(`Berkas tidak bisa dibaca: ${(e as Error).message} Gunakan berkas BAPLIE format JSON atau CSV.`);
    }
  };

  const uniqueCompanies = fileItems
    ? new Set(fileItems.map((i) => (i.shippingLine ?? i.containerNumber.slice(0, 4)).toUpperCase())).size
    : 0;

  return (
    <>
      <Modal open={open} labelledBy="ingest-title" onClose={onClose}>
        <h2 id="ingest-title" className="text-sm font-semibold text-text-primary">Masukkan manifest kedatangan</h2>
        <p className="mt-1 text-xs leading-relaxed text-text-secondary">
          Unggah manifes BAPLIE multi-perusahaan (JSON atau CSV) untuk diprediksi LightGBM &amp; K-Prototypes. Ingin melihat perbandingan penempatan{' '}
          <strong className="text-text-primary">Sebelum vs. Sesudah</strong> dulu?{' '}
          <a
            href="#/workflow"
            onClick={onClose}
            className="inline-flex items-center gap-0.5 font-semibold text-accent-text hover:underline"
          >
            Buka Alur &amp; Simulasi <ArrowRight className="h-3 w-3" aria-hidden />
          </a>
        </p>

        <fieldset className="mt-4 rounded-lg border border-border-subtle p-3">
          <legend className="px-1 text-xs font-semibold text-text-primary">Dari berkas BAPLIE (JSON / CSV)</legend>
          <label htmlFor="manifest-file" className="text-xs text-text-secondary">
            Berkas manifes kedatangan (JSON atau CSV)
          </label>
          <input
            id="manifest-file"
            type="file"
            accept="application/json,.json,text/csv,.csv"
            onChange={(e) => void pick(e.target.files?.[0] ?? null)}
            aria-describedby="manifest-file-help"
            className="mt-1 block w-full rounded-md text-sm text-text-secondary file:mr-3 file:min-h-9 file:cursor-pointer file:rounded-md file:border file:border-border-default file:bg-bg-raised file:px-3 file:text-sm file:font-semibold file:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <p id="manifest-file-help" className="mt-1 text-xs text-text-secondary">
            {file
              ? `${file.name} · ${fileItems ? `${fileItems.length} kontainer dari ${uniqueCompanies} perusahaan siap dikirim` : 'tidak valid'}`
              : 'Mendukung JSON atau CSV (kolom: containerNumber, shippingLine, size, weightTon, ctrType, jobDelDoctype, leadBaplieAtbHours).'}
          </p>
          {fileItems && (
            <div className="mt-2 overflow-x-auto rounded border border-border-subtle bg-bg-page p-2">
              <p className="mb-1 text-[11px] font-semibold text-text-secondary">
                Pratinjau 5 baris pertama (sebelum prediksi ML):
              </p>
              <table className="w-full text-left font-mono text-[11px]">
                <thead className="text-text-secondary">
                  <tr>
                    <th className="pr-2">Nomor BIC</th>
                    <th className="pr-2">Line</th>
                    <th className="pr-2">Ukuran</th>
                    <th className="pr-2">Berat</th>
                    <th>Dokumen</th>
                  </tr>
                </thead>
                <tbody className="text-text-primary">
                  {fileItems.slice(0, 5).map((it) => (
                    <tr key={it.id} className="border-t border-border-subtle/50">
                      <td className="py-0.5 pr-2">{it.containerNumber}</td>
                      <td className="py-0.5 pr-2">{it.shippingLine ?? it.containerNumber.slice(0, 4)}</td>
                      <td className="py-0.5 pr-2">{it.size}ft</td>
                      <td className="py-0.5 pr-2">{it.weightTon}t</td>
                      <td className="py-0.5">{it.jobDelDoctype}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
