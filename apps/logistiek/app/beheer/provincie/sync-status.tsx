import { syncProvincieNowAction } from '@/app/actions/provincie';
import { AdminHead, Facts, Notice, Section, type Fact } from '@/components/kit';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { InfoTip } from '@vtk/ui/info-tip';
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

  const facts: Fact[] = [
    {
      icon: 'clock',
      label: 'Laatst bijgewerkt',
      value: success ?? 'Nog nooit',
      note: success
        ? [
            typeof state.items === 'number' ? `${state.items} in ${state.categories ?? 0} categorieën` : null,
            state.created ? `${state.created} nieuw` : null,
            state.missing ? `${state.missing} niet meer in de catalogus` : null,
          ]
            .filter(Boolean)
            .join(', ')
        : 'De eerste nachtronde of de knop vult de catalogus.',
    },
    {
      icon: 'link',
      label: 'In de catalogus',
      value: `${present} artikels`,
      note: `${linked} gekoppeld aan een item van ons`,
    },
    {
      icon: 'image',
      label: 'Foto’s',
      value: images.referenced === 0 ? 'Nog geen' : `${images.stored} van ${images.referenced} in onze opslag`,
      note:
        images.referenced === 0
          ? 'De volgende ronde zoekt ze op.'
          : [
              images.pending > 0 ? `${images.pending} volgen bij de volgende ronde.` : null,
              images.itemsWithoutCopy > 0
                ? `${images.itemsWithoutCopy} artikels tonen tot dan de foto bij de provincie.`
                : null,
              images.unreferenced > 0
                ? `${images.unreferenced} niet meer gebruikt; die gaan na een week weg.`
                : null,
            ]
              .filter(Boolean)
              .join(' ') || undefined,
    },
  ];
  if (last && success) {
    facts.push({
      icon: 'download',
      label: 'Laatste ronde foto’s',
      value: (
        <span className={last.stopped || last.error ? 'text-vtk-danger' : undefined}>
          {last.error ? 'Mislukt' : `${last.downloaded} nieuw opgehaald`}
        </span>
      ),
      note:
        [
          last.error ? `${last.error}. De catalogus is wel bijgewerkt.` : null,
          !last.error && last.removed > 0 ? `${last.removed} weggehaald.` : null,
          !last.error && last.failed > 0 ? `${last.failed} overgeslagen (geen foto of niet gevonden).` : null,
          !last.error && last.healed > 0 ? `${last.healed} niet meer in de opslag, opnieuw gevraagd.` : null,
          last.stopped ? `Gestopt: ${last.stopped}` : null,
        ]
          .filter(Boolean)
          .join(' ') || undefined,
    });
  }

  return (
    <>
      <AdminHead
        title="Provinciale uitleendienst"
        note="Koppel een artikel aan een item van ons, dan zien leden dat het ook daar te leen is."
        info={
          <InfoTip label="Waar deze catalogus vandaan komt">
            <p>
              De publieke catalogus van de uitleendienst van Vlaams-Brabant (balies in Leuven, Bekkevoort en Asse),
              elke nacht gelezen zonder aan te melden.
            </p>
            <p>
              Bijwerken met de knop duurt een halve minuut tot een minuut. Nieuwe foto&apos;s komen er dan met een
              handvol bij, de rest &apos;s nachts.
            </p>
            <p>
              Met de knop lezen we hun catalogus hoogstens één keer per uur; de nachtronde loopt vanzelf tussen 2 en 6
              uur, en niet binnen 20 uur na een geslaagde ronde.
            </p>
          </InfoTip>
        }
        actions={
          running ? (
            <p className="text-sm font-medium text-vtk-ink" role="status">
              {progress
                ? `Bezig met de foto's: ${progress.done} van ${progress.total}. Ververs de pagina straks.`
                : 'Bezig met bijwerken. Ververs de pagina over een minuut.'}
            </p>
          ) : canRun ? (
            <ConfirmActionButton
              label="Nu bijwerken"
              srLabel="De catalogus van de provincie nu bijwerken"
              action={syncProvincieNowAction}
              successMessage="Catalogus bijgewerkt."
              confirm={false}
            />
          ) : nextAt ? (
            <p className="text-[13px] text-vtk-muted">Opnieuw bijwerken kan vanaf {DATE_TIME.format(nextAt)}.</p>
          ) : null
        }
      />

      {failed && attempt ? (
        <Notice tone="danger" size="small">
          De laatste poging ({attempt}) mislukte: {state.error ?? 'onbekende fout'}
        </Notice>
      ) : null}
      {state.suspicious && !failed ? (
        <Notice size="small">
          De laatste sync vond veel minder artikels dan er stonden. Niets is daarom als verdwenen gemarkeerd; de
          volgende nacht wordt opnieuw gekeken.
        </Notice>
      ) : null}

      <Section>
        <Facts items={facts} />
      </Section>
    </>
  );
}
