'use client';

import { useRef, useState } from 'react';
import { AddButton, FieldSet, IconButton, fieldClass } from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { PhotoCropper } from '@/components/photo-cropper';
import { mediaUrl, thumbUrl } from '@/lib/photo-url';

type Upload = { key: string; label?: string };

/** De codes van `/api/uitleen/upload` als zin; zie `lib/upload.ts`. */
const UPLOAD_ERRORS: Record<string, string> = {
  too_large: 'Dit bestand is groter dan 15 MB. Verklein het en probeer opnieuw.',
  unsupported_file: 'Dit is geen foto of pdf die we kunnen lezen. Probeer een JPEG, PNG of pdf.',
  no_file: 'Er kwam geen bestand mee. Probeer opnieuw.',
  unauthenticated: 'Je bent niet meer ingelogd. Log in een ander tabblad opnieuw in en probeer het dan nog eens.',
  forbidden: 'Enkel het Logistiek-team kan bestanden opladen.',
};

const photoActionClass =
  'min-h-6 font-medium text-vtk-ink underline decoration-vtk-navy/30 underline-offset-4 transition hover:decoration-vtk-navy';

class UploadFailed extends Error {}

async function upload(file: File): Promise<Upload> {
  const form = new FormData();
  form.set('file', file);
  const response = await fetch('/api/uitleen/upload', { method: 'POST', body: form });
  if (!response.ok) {
    const code = ((await response.json().catch(() => null)) as { error?: string } | null)?.error;
    throw new UploadFailed(UPLOAD_ERRORS[code ?? ''] ?? 'Uploaden mislukt. Probeer opnieuw.');
  }
  return response.json() as Promise<Upload>;
}

/** De zin voor een mislukte upload: die van de server, of een algemene. */
function uploadMessage(error: unknown, fallback: string): string {
  return error instanceof UploadFailed ? error.message : fallback;
}

/**
 * De foto's van één item, als één lijst.
 *
 * Er stonden hier twee uploadknoppen naast elkaar: één voor "de foto"
 * (`photoKey`) en één voor "extra foto's" (`photos`). Wie een eerste foto
 * uploadde moest dus raden in welk van de twee vakken ze hoorde, en wie de
 * verkeerde koos, kreeg geen beeld in de catalogus. Het onderscheid is er nog
 * wel in de database, maar het is hier geen keuze meer: de eerste foto is de
 * thumbnail, en met "Thumbnail maken" schuif je een andere naar voren.
 */
export function PhotosEditor({ initial }: { initial: Array<{ key: string }> }) {
  const [photos, setPhotos] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** De foto waarvan het thumbnailgedeelte gekozen wordt (M6). */
  const [cropping, setCropping] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setError(null);
    try {
      const added = await Promise.all(Array.from(files).map(upload));
      setPhotos((current) => [...current, ...added.map(({ key }) => ({ key }))]);
    } catch (error) { setError(uploadMessage(error, 'Uploaden mislukt. Probeer opnieuw.')); }
    finally { setBusy(false); }
  }

  /** Naar voren schuiven in plaats van omwisselen: de volgorde van de rest blijft. */
  const makeCover = (key: string) =>
    setPhotos((all) => [...all.filter((photo) => photo.key === key), ...all.filter((photo) => photo.key !== key)]);

  /**
   * Het bijgesneden beeld wordt een nieuwe foto en gaat vooraan staan; de
   * originele blijft in de galerij (M6). Zo verlies je nooit het volledige
   * beeld door een keuze over de thumbnail.
   */
  async function useCropped(file: File) {
    setCropping(null);
    setBusy(true);
    setError(null);
    try {
      const added = await upload(file);
      setPhotos((all) => [{ key: added.key }, ...all.filter((photo) => photo.key !== added.key)]);
    } catch (error) {
      setError(uploadMessage(error, 'Bijsnijden mislukt. Probeer opnieuw.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FieldSet
      legend="Foto’s"
      span="full"
      hint="De eerste foto is de thumbnail in de catalogus; de rest staat op de detailpagina."
    >
      {/* De eerste is de thumbnail, de rest is de galerij. */}
      <input type="hidden" name="photoKey" value={photos[0]?.key ?? ''} />
      <input type="hidden" name="photos" value={JSON.stringify(photos.slice(1))} />
      <div className="flex flex-wrap gap-3">
        {photos.map((photo, index) => (
          <figure key={photo.key} className="grid w-32 gap-1.5">
            <div
              className={`relative h-24 overflow-hidden rounded-xl border bg-vtk-paper-2 ${index === 0 ? 'border-vtk-navy' : 'border-vtk-navy/15'}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumbUrl(photo.key)}
                alt={`Foto ${index + 1}`}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                onClick={() => setPhotos((all) => all.filter((p) => p.key !== photo.key))}
                className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-vtk-scrim/80 text-vtk-on-dark transition hover:bg-vtk-scrim"
                title="Foto verwijderen"
                aria-label={`Foto ${index + 1} verwijderen`}
              >
                <LogisticsIcon name="close" className="h-3.5 w-3.5" strokeWidth={2.2} />
              </button>
            </div>
            {/* Onder de foto en altijd zichtbaar: op een tablet in de loods
                bestaat hoveren niet. */}
            <figcaption className="flex min-h-7 items-center justify-between gap-1 text-[12.5px]">
              {index === 0 ? (
                <>
                  <span className="font-semibold text-vtk-ink">Thumbnail</span>
                  <button type="button" onClick={() => setCropping(photo.key)} className={photoActionClass}>
                    Bijsnijden
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => makeCover(photo.key)} className={photoActionClass}>
                  Thumbnail maken
                </button>
              )}
            </figcaption>
          </figure>
        ))}
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="grid h-24 w-32 place-content-center justify-items-center gap-1 rounded-xl border border-dashed border-vtk-navy/30 text-[13px] font-semibold text-vtk-ink transition hover:border-solid hover:border-vtk-navy disabled:opacity-50"
        >
          <LogisticsIcon name="image" className="h-5 w-5 text-vtk-muted" />
          {busy ? 'Uploaden…' : 'Foto’s kiezen'}
        </button>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          add(e.target.files);
          e.target.value = '';
        }}
      />
      {error ? (
        <p role="alert" className="text-[13px] font-semibold text-vtk-danger">
          {error}
        </p>
      ) : null}
      {cropping ? (
        <PhotoCropper src={mediaUrl(cropping)} onCancel={() => setCropping(null)} onCropped={useCropped} />
      ) : null}
    </FieldSet>
  );
}

type Property = { label: string; value: string };
export function PropertiesEditor({ initial }: { initial: Property[] }) {
  const [rows, setRows] = useState<Property[]>(initial.length ? initial : [{ label: '', value: '' }]);
  const update = (index: number, change: Partial<Property>) => setRows((all) => all.map((row, i) => i === index ? { ...row, ...change } : row));
  return (
    <div className="grid gap-2">
      <input
        type="hidden"
        name="properties"
        value={JSON.stringify(rows.filter((row) => row.label.trim() && row.value.trim()))}
      />
      {rows.map((row, index) => (
        <div key={index} className="flex items-center gap-2">
          <input
            value={row.label}
            onChange={(e) => update(index, { label: e.target.value })}
            placeholder="Bv. Afmetingen"
            aria-label={`Eigenschap ${index + 1}`}
            className={`${fieldClass} flex-1`}
          />
          <input
            value={row.value}
            onChange={(e) => update(index, { value: e.target.value })}
            placeholder="Bv. 40 × 30 cm"
            aria-label={`Waarde van ${row.label || `eigenschap ${index + 1}`}`}
            className={`${fieldClass} flex-[1.4]`}
          />
          <IconButton
            icon="close"
            size="small"
            label="Eigenschap verwijderen"
            srLabel={`Eigenschap verwijderen: ${row.label || index + 1}`}
            onClick={() => setRows((all) => all.filter((_, i) => i !== index))}
          />
        </div>
      ))}
      <div>
        <AddButton onClick={() => setRows((all) => [...all, { label: '', value: '' }])}>Eigenschap</AddButton>
      </div>
    </div>
  );
}

type Download = { key: string; label: string };
export function DownloadsEditor({ initial }: { initial: Download[] }) {
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false);
  // Zonder dit faalde een geweigerde pdf stil: de knop werd weer klikbaar en er
  // verscheen niets.
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  async function add(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try { const result = await upload(file); setRows((all) => [...all, { key: result.key, label: file.name.replace(/\.pdf$/i, '') }]); }
    catch (failure) { setError(uploadMessage(failure, 'Uploaden mislukt. Probeer opnieuw.')); }
    finally { setBusy(false); }
  }
  return (
    <div className="grid gap-2">
      <input
        type="hidden"
        name="downloads"
        value={JSON.stringify(rows.filter((row) => row.key && row.label.trim()))}
      />
      {rows.map((row, index) => (
        <div key={row.key} className="flex items-center gap-2">
          <input
            value={row.label}
            onChange={(e) =>
              setRows((all) => all.map((entry, i) => (i === index ? { ...entry, label: e.target.value } : entry)))
            }
            className={`${fieldClass} flex-1`}
            aria-label="Naam download"
          />
          <IconButton
            icon="close"
            size="small"
            label="Verwijderen"
            srLabel={`Verwijderen: ${row.label}`}
            onClick={() => setRows((all) => all.filter((_, i) => i !== index))}
          />
        </div>
      ))}
      <div>
        <AddButton onClick={() => inputRef.current?.click()} disabled={busy}>
          {busy ? 'Uploaden…' : 'Pdf toevoegen'}
        </AddButton>
      </div>
      {error ? (
        <p role="alert" className="text-[13px] font-semibold text-vtk-danger">
          {error}
        </p>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          add(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
}
