import { syncProvincieNowAction } from '@/app/actions/provincie';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import type { ProvincieSyncState } from '@/lib/provincie/schedule';
import type { ImageSyncProgress } from '@/lib/provincie/image-sync';

/** Wat er van de foto's in onze bucket staat (`provincieImageStats`). */
export type ImageStats = {
  referenced: number;
  stored: number;
  pending: number;
  unreferenced: number;
  itemsWithoutCopy: number;
};

const DATE_TIME = new Intl.DateTimeFormat('nl-BE', {
  timeZone: 'Europe/Brussels',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function when(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : DATE_TIME.format(date);
}

/** De kop van /beheer/provincie: wat dit is, hoe vers het is, en de knop. */
export function SyncStatus({
  state,
  running,
  canRun,
  nextAt,
  present,
  linked,
  images,
  progress,
}: {
  state: ProvincieSyncState;
  running: boolean;
  canRun: boolean;
  nextAt: Date | null;
  present: number;
  linked: number;
  images: ImageStats;
  /** Hoe ver de foto's van de lopende ronde staan, of `null`. */
  progress: ImageSyncProgress | null;
}) {
  const last = state.images;
  const success = when(state.lastSuccessAt);
  const attempt = when(state.lastAttemptAt);
  const failed = state.ok === false;

  return (
    <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-2xl font-semibold tracking-[-0.03em] text-vtk-ink">Provinciale uitleendienst</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-vtk-body">
            De publieke catalogus van de uitleendienst van Vlaams-Brabant (balies in Leuven, Bekkevoort en Asse),
            elke nacht gelezen zonder aan te melden. Koppel een artikel aan een item van ons, dan ziet een lid op
            de pagina van dat item dat hij het ook bij de provincie kan lenen.
          </p>
        </div>
        {running ? (
          <p className="text-sm font-medium text-vtk-ink" role="status">
            {progress
              ? `Bezig met de foto's: ${progress.done} van ${progress.total}. Ververs de pagina straks.`
              : 'Bezig met bijwerken. Ververs de pagina over een minuut.'}
          </p>
        ) : canRun ? (
          <div className="flex flex-col items-start gap-1.5 sm:items-end">
            <ConfirmActionButton
              label="Nu bijwerken"
              srLabel="De catalogus van de provincie nu bijwerken"
              action={syncProvincieNowAction}
              successMessage="Catalogus bijgewerkt."
              confirm={false}
              variant="secondary"
            />
            <p className="text-xs text-vtk-muted">
              Duurt een halve minuut tot een minuut. Nieuwe foto&apos;s komen er dan met een handvol bij, de rest
              &apos;s nachts.
            </p>
          </div>
        ) : null}
      </div>

      <dl className="mt-5 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
        <dt className="text-vtk-muted">Laatst bijgewerkt</dt>
        <dd className="text-vtk-ink">
          {success ? (
            <>
              {success}
              {typeof state.items === 'number' ? `: ${state.items} artikels in ${state.categories ?? 0} categorieën` : ''}
              {state.created ? `, ${state.created} nieuw` : ''}
              {state.missing ? `, ${state.missing} niet meer in de catalogus` : ''}
            </>
          ) : (
            'Nog nooit. De eerste nachtronde of de knop vult de catalogus.'
          )}
        </dd>
        <dt className="text-vtk-muted">In de catalogus</dt>
        <dd className="text-vtk-ink">
          {present} artikels, waarvan {linked} gekoppeld aan een item van ons
        </dd>
        <dt className="text-vtk-muted">Foto&apos;s</dt>
        <dd className="text-vtk-ink">
          {images.referenced === 0 ? (
            'Nog geen. De volgende ronde leest welke foto\'s de artikels hebben.'
          ) : (
            <>
              {images.stored} van {images.referenced} in onze opslag
              {images.pending > 0 ? `, ${images.pending} volgen bij de volgende ronde` : ''}
              {images.itemsWithoutCopy > 0
                ? ` (${images.itemsWithoutCopy} artikels tonen tot dan de foto bij de provincie)`
                : ''}
              {images.unreferenced > 0
                ? `. ${images.unreferenced} niet meer gebruikt; die gaan na een week weg.`
                : ''}
            </>
          )}
        </dd>
        {last && success ? (
          <>
            <dt className="text-vtk-muted">Laatste ronde foto&apos;s</dt>
            <dd className={last.stopped || last.error ? 'text-vtk-danger' : 'text-vtk-body'}>
              {last.error
                ? `Mislukt: ${last.error}. De catalogus is wel bijgewerkt.`
                : [
                    `${last.downloaded} nieuw opgehaald`,
                    last.removed > 0 ? `${last.removed} weggehaald` : null,
                    last.failed > 0 ? `${last.failed} overgeslagen (geen foto of niet gevonden)` : null,
                    last.healed > 0 ? `${last.healed} niet meer in de opslag, opnieuw gevraagd` : null,
                  ]
                    .filter(Boolean)
                    .join(', ')}
              {last.stopped ? `. Gestopt: ${last.stopped}` : ''}
            </dd>
          </>
        ) : null}
        {!running && !canRun && nextAt ? (
          <>
            <dt className="text-vtk-muted">Opnieuw bijwerken</dt>
            <dd className="text-vtk-body">
              Kan vanaf {DATE_TIME.format(nextAt)}. Met de knop lezen we hun catalogus hoogstens één keer per uur; de
              nachtronde loopt vanzelf tussen 2 en 6 uur, en niet binnen 20 uur na een geslaagde ronde.
            </dd>
          </>
        ) : null}
        {failed && attempt ? (
          <>
            <dt className="text-vtk-muted">Laatste poging</dt>
            <dd className="font-medium text-vtk-danger">
              {attempt}, mislukt: {state.error ?? 'onbekende fout'}
            </dd>
          </>
        ) : null}
        {state.suspicious && !failed ? (
          <>
            <dt className="text-vtk-muted">Let op</dt>
            <dd className="text-vtk-body">
              De laatste sync vond veel minder artikels dan er stonden. Niets is daarom als verdwenen gemarkeerd; de
              volgende nacht wordt opnieuw gekeken.
            </dd>
          </>
        ) : null}
      </dl>
    </section>
  );
}
