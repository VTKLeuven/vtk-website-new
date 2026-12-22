'use client';

import { useEffect, useState, useTransition, type CSSProperties } from 'react';
import {
  removeDriverAction,
  saveDriverNoteAction,
  saveDriverPhoneAction,
  setDriverColorAction,
  setDriverCustomColorAction,
  setDriverVanAction,
} from '@/app/actions/beheer';
import {
  CUSTOM_COLOR_NAME,
  CUSTOM_COLOR_START,
  DRIVER_COLOR_COUNT,
  customColorCss,
  driverColorIndex,
  driverColorName,
  driverColorVar,
  serializeCustomColor,
  type CustomDriverColor,
} from '@/lib/driver-colors';
import { CustomColorSliders } from './custom-color-sliders';
import { useToast } from '@vtk/ui/toast';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import {
  ActionButton,
  Block,
  DetailGrid,
  Empty,
  Facts,
  Field,
  FoldRow,
  Group,
  GroupTitle,
  Meta,
  Panel,
  Tag,
  TextLink,
  fieldClass,
} from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { Avatar } from '@/components/person-avatar';
import { SaveForm } from '@/components/ui/save-form';
import { PhoneLink } from '@/components/phone-link';
import { SortChips, useSort } from '@/app/beheer/sortable-header';
import { compareText, type SortDir } from '@/app/beheer/sort';
import type { DriverPoolEntry } from '@/lib/uitleen-server';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

/**
 * Wat er onder "Telefoon" staat. Enkel wanneer het nummer niet van het team
 * komt: bij een vastgelegd nummer zou "(vastgelegd)" op elke rij staan zodra het
 * beheer zijn werk gedaan heeft, en dat zegt dan niets meer.
 */
function phoneOrigin(source: DriverPoolEntry['phoneSource']): string | null {
  if (source === 'PROFILE') return 'van zijn profiel';
  if (source === 'HISTORY') return 'uit een eerdere aanvraag';
  return null;
}

function tripsLabel(entry: DriverPoolEntry): string {
  if (entry.upcomingTrips > 0) {
    return `${entry.upcomingTrips} komende rit${entry.upcomingTrips === 1 ? '' : 'ten'}`;
  }
  if (entry.totalTrips > 0) {
    return `${entry.totalTrips} rit${entry.totalTrips === 1 ? '' : 'ten'} gereden`;
  }
  return 'nog geen ritten';
}

function removeDescription(entry: DriverPoolEntry): string {
  const base = `${entry.name} verdwijnt uit de chauffeurskeuze bij een rit.`;
  if (entry.upcomingTrips === 1) {
    return `${base} De rit die al toegewezen is, blijft staan; ${entry.name} blijft die ook zien. Wil je die rit aan iemand anders geven, wijs er dan eerst een andere chauffeur aan toe.`;
  }
  if (entry.upcomingTrips > 1) {
    return `${base} De ${entry.upcomingTrips} ritten die al toegewezen zijn, blijven staan; ${entry.name} blijft ze ook zien. Wil je die ritten aan iemand anders geven, wijs ze dan eerst een andere chauffeur toe.`;
  }
  return `${base} De historiek van gereden ritten blijft bewaard.`;
}

/**
 * De kleur van deze chauffeur in de transportplanning (K1).
 *
 * Een palet van vierentwintig tinten in een raster, in de huisvolgorde van het
 * spectrum: blauw, groen, geel, oranje, rood, roze, paars, neutraal. Het waren
 * er acht in een rijtje, en dat was te weinig zodra er meer dan acht mensen
 * rijden; dan deelden twee chauffeurs een kleur op precies de week waarin het
 * druk was.
 *
 * **Een palet, en daarnaast drie schuiven voor wie iets anders wil.** De tekst
 * in een blok heeft één kleur, dus een vulling moet binnen een bereik blijven
 * waar die tekst leesbaar is; een kleurenwiel met vrije helderheid levert binnen
 * de maand een donkerblauw op waarop niemand het uur nog leest. De schuiven
 * (tint, levendigheid, kracht) laten dus alle tinten en alle verzadigingen toe,
 * maar de kracht kiest enkel binnen dat bereik, en per lichte of donkere modus.
 * Zie `customColorCss`.
 *
 * **Ingeklapt tot één knop.** Vierentwintig bolletjes bij elke chauffeur maakten
 * van een lijst van tien mensen een muur van tweehonderdveertig stippen, en je
 * kijkt naar hoogstens één ervan. De knop toont de kleur die deze chauffeur nu
 * heeft, met haar naam; het palet klapt eronder open. In de rij zelf en niet als
 * venster erboven: het paneel snijdt af wat buiten zijn afgeronde rand valt.
 *
 * De knop onderaan in het palet zet hem terug op de kleur die uit zijn id volgt.
 * Die standaardkleur staat er als bolletje bij, want "standaard" is hier een
 * kleur en geen leegte.
 */
function DriverColorPicker({ entry }: { entry: DriverPoolEntry }) {
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const active = entry.colorIndex;
  const saved = entry.customColor;
  const fallback = driverColorIndex(entry.id);
  const shown = active ?? fallback;
  // Geen paletkleur en geen eigen kleur: de kleur uit zijn id.
  const usesDefault = active === null && saved === null;
  const [showCustom, setShowCustom] = useState(saved !== null);
  const [draft, setDraft] = useState<CustomDriverColor>(saved ?? CUSTOM_COLOR_START);
  // Wat er nu staat en wat de schuiven tonen, vergeleken op de opgeslagen tekst.
  const draftIsSaved = saved !== null && serializeCustomColor(saved) === serializeCustomColor(draft);

  function choose(colorIndex: number | null) {
    setOpen(false);
    startTransition(async () => {
      const result = await unsentGuard.run(() => setDriverColorAction(entry.id, colorIndex));
      if (result === UNSENT) return;
      if (result.ok) {
        showToast({ message: result.message ?? 'Opgeslagen.', variant: 'success' });
      } else {
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  }

  function applyCustom() {
    setOpen(false);
    startTransition(async () => {
      const result = await unsentGuard.run(() => setDriverCustomColorAction(entry.id, draft));
      if (result === UNSENT) return;
      if (result.ok) {
        showToast({ message: result.message ?? 'Opgeslagen.', variant: 'success' });
      } else {
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  }

  // Sluiten met Escape of met de knop zelf. Niet meer door ernaast te klikken: het
  // palet staat nu in de rij, en dichtklappen op `pointerdown` verschuift dan de
  // knop eronder waar iemand net op drukt.
  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="grid justify-items-start gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="inline-flex min-h-9 items-center gap-2 rounded-full border border-vtk-navy/15 bg-vtk-surface px-3 text-[13px] font-semibold text-vtk-ink transition hover:border-vtk-navy/50 disabled:opacity-50"
      >
        <span
          aria-hidden
          className="h-4 w-4 rounded-full border border-vtk-navy/20"
          style={{ backgroundColor: saved ? customColorCss(saved) : `var(--driver-${shown})` }}
        />
        {saved ? CUSTOM_COLOR_NAME : driverColorName(shown)}
        {usesDefault ? <span className="font-normal text-vtk-muted">(standaard)</span> : null}
        <LogisticsIcon
          name="chevron"
          className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
        />
        <span className="sr-only">Kleur kiezen voor {entry.name}</span>
      </button>

      {open ? (
        <div
          className="grid w-full max-w-[19rem] gap-2.5 rounded-[14px] bg-vtk-paper-2 p-3"
          role="group"
          aria-label={`Kleur voor ${entry.name}`}
        >
          {/* Acht op een rij: de eerste drie rijen zijn de pastels van het begin
              (24, elk bij een stuk van het spectrum), de laatste twee de
              middentonen die erbij kwamen (F6.7). */}
          <div
            className="grid justify-items-center gap-1.5"
            style={{ gridTemplateColumns: 'repeat(8, minmax(0, 1fr))' }}
          >
            {Array.from({ length: DRIVER_COLOR_COUNT }, (_, index) => index + 1).map((index) => (
              <button
                key={index}
                type="button"
                disabled={pending}
                onClick={() => choose(index)}
                aria-pressed={active === index}
                title={driverColorName(index)}
                className={`h-6 w-6 rounded-full border transition disabled:opacity-50 ${
                  active === index
                    ? 'border-vtk-navy ring-2 ring-vtk-navy/40'
                    : 'border-vtk-navy/20 hover:border-vtk-navy/50'
                }`}
                style={{ backgroundColor: `var(--driver-${index})` }}
              >
                <span className="sr-only">
                  {driverColorName(index)} voor {entry.name}
                </span>
              </button>
            ))}
          </div>

          {/* Eigen kleur: ingeklapt tot één knop, want de schuiven zijn bijna
              driemaal de hoogte van het palet en de meeste chauffeurs krijgen
              een paletkleur. Staat er al een eigen kleur, dan staat hij open. */}
          <button
            type="button"
            onClick={() => setShowCustom((value) => !value)}
            aria-expanded={showCustom}
            className={`inline-flex min-h-9 w-full items-center gap-2 rounded-full border bg-vtk-surface px-3 text-[13px] font-semibold text-vtk-ink transition hover:border-vtk-navy/50 ${
              saved ? 'border-vtk-navy' : 'border-vtk-navy/15'
            }`}
          >
            <span
              aria-hidden
              className="h-4 w-4 rounded-full border border-vtk-navy/20"
              style={{ backgroundColor: customColorCss(draft) }}
            />
            {CUSTOM_COLOR_NAME}
            <LogisticsIcon
              name="chevron"
              className={`ml-auto h-3.5 w-3.5 transition-transform ${showCustom ? 'rotate-180' : ''}`}
            />
            <span className="sr-only">maken met schuiven voor {entry.name}</span>
          </button>
          {showCustom ? (
            <div className="grid gap-3 px-1 py-1">
              <CustomColorSliders value={draft} onChange={setDraft} disabled={pending} />
              <ActionButton size="small" disabled={pending || draftIsSaved} onClick={applyCustom}>
                {draftIsSaved ? 'Deze kleur staat erop' : 'Eigen kleur toepassen'}
              </ActionButton>
            </div>
          ) : null}

          <button
            type="button"
            disabled={pending || usesDefault}
            onClick={() => choose(null)}
            aria-pressed={usesDefault}
            title="Terug op de standaardkleur"
            className={`inline-flex min-h-9 w-full items-center gap-2 rounded-full border bg-vtk-surface px-3 text-[13px] font-semibold text-vtk-ink transition hover:border-vtk-navy/50 disabled:opacity-60 ${
              usesDefault ? 'border-vtk-navy' : 'border-vtk-navy/15'
            }`}
          >
            <span
              aria-hidden
              className="h-4 w-4 rounded-full border border-vtk-navy/20"
              style={{ backgroundColor: driverColorVar(entry.id) }}
            />
            Standaard
            <span className="sr-only">kleur voor {entry.name}</span>
          </button>
        </div>
      ) : null}

      {active !== null && active === fallback ? (
        <p className="kit-field-hint">
          Dit is toevallig ook de standaardkleur van {entry.name}.
        </p>
      ) : null}
    </div>
  );
}

/**
 * Eén chauffeur, dichtgeklapt (M4 uit de audit van november 2026): zijn kleur,
 * of hij met de kar rijdt, zijn nummer en zijn ritten staan in de rij, de rest
 * na een klik. Open was elke chauffeur op een telefoon een scherm hoog.
 */
function DriverRow({ entry }: { entry: DriverPoolEntry }) {
  const swatch = entry.customColor
    ? customColorCss(entry.customColor)
    : `var(--driver-${entry.colorIndex ?? driverColorIndex(entry.id)})`;
  const hasTrips = entry.totalTrips > 0 || entry.upcomingTrips > 0;
  return (
    <FoldRow
      lead={<Avatar name={entry.name} color={swatch} />}
      title={entry.name}
      tags={entry.inactive ? <Tag>Gedeactiveerd</Tag> : null}
      meta={
        <>
          <Meta strong={entry.phone !== null} icon="phone" label="Telefoon">
            {entry.phone ?? 'geen telefoon'}
          </Meta>
          <Meta icon="van">{entry.canDriveVan ? 'Rijdt met de kar' : 'Niet met de kar'}</Meta>
        </>
      }
      middle={entry.note}
      side={
        <span className="kit-meta">
          <Meta strong={entry.upcomingTrips > 0} icon="planning">
            {tripsLabel(entry)}
          </Meta>
        </span>
      }
      dim={entry.inactive}
    >
      <DetailGrid>
        <Block title="Bereiken" as="h4">
          <Facts
            layout="stack"
            items={[
              {
                icon: 'mail',
                label: 'E-mail',
                value: (
                  <a
                    href={`mailto:${entry.email}`}
                    className="break-all underline decoration-vtk-yellow decoration-2 underline-offset-4"
                  >
                    {entry.email}
                  </a>
                ),
              },
              // Het nummer waarop je deze chauffeur bereikt. Staat naast de e-mail
              // en niet in de notitie: een chauffeur die niet komt opdagen, bel je,
              // en dan wil je niet eerst een vrije tekst moeten lezen. Komt het
              // niet van het team, dan staat eronder waar het wél vandaan komt.
              {
                icon: 'phone',
                label: 'Telefoon',
                value: entry.phone ? <PhoneLink number={entry.phone} /> : 'niet gekend',
                note: phoneOrigin(entry.phoneSource),
              },
              // Klikbaar (T9): "2 ritten gereden" riep de vraag op wélke, en of niet
              // altijd dezelfde persoon de late ritten krijgt.
              {
                icon: 'planning',
                label: 'Ritten',
                value: hasTrips ? (
                  <TextLink href={`/beheer/chauffeurs/${entry.id}`}>{tripsLabel(entry)}</TextLink>
                ) : (
                  tripsLabel(entry)
                ),
              },
            ]}
          />
        </Block>

        <Block title="In de planning" as="h4">
          {/* De karvlag staat hier en niet in de notitie: de keuzelijst bij een rit
              met de kar splitst hierop, en vrije tekst kan dat niet. Bewust tekst
              en geen icoon: dit is geen actie op de rij maar een instelling met
              twee toestanden, en een icoon toont de uit-stand enkel als "hetzelfde,
              maar vager". */}
          <div className="grid justify-items-start gap-1.5">
            <span className="kit-field-label">Kar</span>
            <ConfirmActionButton
              label={entry.canDriveVan ? 'Rijdt met de kar' : 'Niet met de kar'}
              srLabel={
                entry.canDriveVan
                  ? `${entry.name} rijdt met de kar; klik om dat weg te halen`
                  : `${entry.name} rijdt niet met de kar; klik om dat aan te zetten`
              }
              variant={entry.canDriveVan ? 'secondary' : 'ghost'}
              successMessage={entry.canDriveVan ? 'Rijdt niet met de kar.' : 'Rijdt ook met de kar.'}
              action={setDriverVanAction.bind(null, entry.id, !entry.canDriveVan)}
              confirm={false}
            />
          </div>
          <div className="grid gap-1.5">
            <span className="kit-field-label">Kleur</span>
            <DriverColorPicker entry={entry} />
          </div>
        </Block>

        <Block title="Aanpassen" as="h4">
          {/* Het nummer vastleggen kan bij iedereen, ook bij wie via de post
              chauffeur is: de actie maakt de rij aan wanneer ze nog niet bestaat,
              net als de karvlag en de kleur. */}
          <SaveForm
            action={saveDriverPhoneAction}
            submitLabel="Opslaan"
            submitVariant="ghost"
            submitSize="sm"
            savingLabel="Opslaan..."
            savedMessage="Telefoonnummer opgeslagen."
            errorMessages={{ NOT_FOUND: 'Dit lid bestaat niet (meer) op vtk.be.' }}
            className="grid gap-2"
          >
            <input type="hidden" name="userId" value={entry.id} />
            <Field label={entry.phone && entry.phoneSource === 'TEAM' ? 'Telefoon bewerken' : 'Telefoon vastleggen'}>
              <input
                type="tel"
                name="phone"
                defaultValue={entry.phoneSource === 'TEAM' ? (entry.phone ?? '') : ''}
                placeholder={entry.phoneSource !== 'TEAM' && entry.phone ? entry.phone : '+32 4..'}
                className={fieldClass}
              />
            </Field>
          </SaveForm>

          {entry.driverRowId ? (
            <SaveForm
              action={saveDriverNoteAction}
              submitLabel="Opslaan"
              submitVariant="ghost"
              submitSize="sm"
              savingLabel="Opslaan..."
              savedMessage="Notitie opgeslagen."
              errorMessages={{ NOT_FOUND: 'Deze chauffeur staat niet meer in de lijst.' }}
              className="grid gap-2"
            >
              <input type="hidden" name="driverRowId" value={entry.driverRowId} />
              <Field label={entry.note ? 'Notitie bewerken' : 'Notitie toevoegen'}>
                <input
                  type="text"
                  name="note"
                  defaultValue={entry.note ?? ''}
                  placeholder="bv. rijbewijs B, rijdt niet met de kar"
                  className={fieldClass}
                />
              </Field>
            </SaveForm>
          ) : null}
        </Block>
      </DetailGrid>

      {entry.driverRowId ? (
        <div className="flex items-center justify-end gap-2 border-t border-vtk-navy/10 pt-3">
          <span className="kit-quiet" aria-hidden>
            Uit de lijst halen
          </span>
          <ConfirmActionButton
            label={`Uit chauffeurslijst halen: ${entry.name}`}
            confirmLabel="Uit chauffeurslijst halen"
            icon={<LogisticsIcon name="trash" className="h-4 w-4" />}
            successMessage="Chauffeur uit de lijst gehaald."
            action={removeDriverAction.bind(null, entry.driverRowId)}
            destructive
            dialogTitle="Uit de chauffeurslijst halen?"
            dialogDescription={removeDescription(entry)}
          />
        </div>
      ) : null}
    </FoldRow>
  );
}

type DriverSortKey = 'name' | 'trips' | 'van';

const DRIVER_SORTS = [
  { key: 'name', label: 'Naam' },
  { key: 'trips', label: 'Aantal ritten' },
  { key: 'van', label: 'Rijdt met de kar' },
] as const satisfies ReadonlyArray<{ key: DriverSortKey; label: string }>;

/** Een rondje is smaller dan de datumtegel waar de eerste kolom op rekent. */
const AVATAR_COLUMN = { '--kit-lead-width': '32px', '--kit-lead-width-small': '28px' } as CSSProperties;

/** Sorteert binnen een groep; de groepen zelf blijven staan waar ze staan. */
function sortDrivers(
  drivers: DriverPoolEntry[],
  key: DriverSortKey,
  dir: SortDir
): DriverPoolEntry[] {
  const factor = dir === 'asc' ? 1 : -1;
  return [...drivers].sort((a, b) => {
    if (key === 'trips') {
      const diff = a.totalTrips + a.upcomingTrips - (b.totalTrips + b.upcomingTrips);
      return diff !== 0 ? diff * factor : compareText(a.name, b.name, 'asc');
    }
    if (key === 'van') {
      const diff = Number(a.canDriveVan) - Number(b.canDriveVan);
      return diff !== 0 ? diff * factor : compareText(a.name, b.name, 'asc');
    }
    return compareText(a.name, b.name, dir);
  });
}

/**
 * De volledige chauffeurslijst: eerst wie via de post Logistiek chauffeur is,
 * daarna wie het team zelf toevoegde. Beide groepen staan in dezelfde lijst,
 * want dit is precies de keuzelijst die je bij een rit te zien krijgt.
 */
export function DriverList({ drivers }: { drivers: DriverPoolEntry[] }) {
  // Sorteren binnen de twee groepen (T10). De groepen zelf blijven gescheiden:
  // wie via de post chauffeur is, beheer je op vtk.be en wie je zelf toevoegde
  // hier, en die twee door elkaar husselen maakt niet duidelijker wie wat is.
  const { key, dir, toggle } = useSort<DriverSortKey>('name');
  const fromPost = sortDrivers(
    drivers.filter((driver) => driver.source === 'POST'),
    key,
    dir
  );
  const extra = sortDrivers(
    drivers.filter((driver) => driver.source === 'EXTRA'),
    key,
    dir
  );

  return (
    <div className="grid gap-[22px]" style={AVATAR_COLUMN}>
      <Group labelledBy="chauffeurs-post">
        <GroupTitle
          id="chauffeurs-post"
          title="Post Logistiek"
          count={fromPost.length}
          note="Beheer je op vtk.be"
          action={<SortChips options={DRIVER_SORTS} activeKey={key} dir={dir} onSort={toggle} />}
        />
        {fromPost.length === 0 ? (
          <Empty>De post heeft dit werkingsjaar nog geen leden.</Empty>
        ) : (
          <Panel>
            {fromPost.map((entry) => (
              <DriverRow key={entry.id} entry={entry} />
            ))}
          </Panel>
        )}
      </Group>

      <Group labelledBy="chauffeurs-extra">
        <GroupTitle id="chauffeurs-extra" title="Zelf toegevoegd" count={extra.length} />
        {extra.length === 0 ? (
          <Empty>Nog niemand toegevoegd.</Empty>
        ) : (
          <Panel>
            {extra.map((entry) => (
              <DriverRow key={entry.id} entry={entry} />
            ))}
          </Panel>
        )}
      </Group>
    </div>
  );
}
