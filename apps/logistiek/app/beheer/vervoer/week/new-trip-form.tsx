'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { Button } from '@vtk/ui';
import { adminCreateTransportAction } from '@/app/actions/beheer';
import { QuarterDateTime } from '@/components/quarter-datetime';
import { useToast } from '@vtk/ui/toast';
import { DriverOptions } from '../driver-select';
import { RepeatFields } from './repeat-fields';
import { defaultRepeatDraft, repeatFromDraft, weekdayOfLocal, type RepeatDraft } from '@/lib/recurrence';
import { TripEventSelect, type TripEventOption } from '@/components/trip-event-select';
import type { DriverOption } from '@/lib/uitleen-server';
import { OTHER_REQUESTER, toDatetimeLocalValue, type TripHandoverMode } from '@/lib/uitleen';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

/**
 * Een rit inplannen vanuit de kalender (P4).
 *
 * De rit komt meteen als goedgekeurd binnen: het team vraagt niets aan zichzelf,
 * en ze daarna nog eens laten goedkeuren zou een lege stap zijn die blijft
 * openstaan. De botsingscontrole loopt daarom bij het opslaan.
 *
 * Wat er níét in staat: heen-en-terug en meerdere voertuigen tegelijk. Die
 * bestaan voor een aanvraag van een lid, waar ze samen beslist moeten worden;
 * wie hier twee ritten plant, tekent er gewoon twee. Dat scheelt een formulier
 * met vier tijdvelden voor het geval dat.
 */

const inputClass =
  'w-full rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 py-2 text-sm text-vtk-ink';

/**
 * Wat er gebeurt zodra je de rit doorgeeft, volgens de instelling (F4.8b).
 *
 * Deze zin stond hier hard als "de verantwoordelijken krijgen een mail". Staat
 * de melding op niemand, dan beloofde het formulier iets wat niet gebeurde, en
 * dat is precies het soort belofte waarvan je pas de dag van de rit merkt dat
 * ze niet klopte.
 */
const HANDOVER_HINTS: Record<TripHandoverMode, string> = {
  NIEMAND: 'Die post ziet de rit onder "Mijn ritten" en duidt daar zelf een chauffeur aan. Er vertrekt geen mail.',
  LEADS: 'De verantwoordelijken van die post krijgen een mail om een chauffeur aan te duiden.',
  POSTADRES: 'Het postadres van die post krijgt een mail om een chauffeur aan te duiden.',
  ADRES: 'Het vaste adres uit de instellingen krijgt een mail om een chauffeur aan te duiden.',
};

export type NewTripValues = {
  startAt: string;
  endAt: string;
  vehicleId: string;
  /** Een post- of werkgroep-id, leeg (Logistiek zelf) of {@link OTHER_REQUESTER}. */
  groupId: string;
  /** Enkel bij {@link OTHER_REQUESTER}: voor wie de rit dan wél rijdt. */
  requesterName: string;
  driverId: string;
  /** De post die zelf een chauffeur aanduidt, of leeg (Logistiek regelt het). */
  assignedGroupId: string;
  /** Het evenement waar de rit onder hangt (A8); leeg is geen evenement. */
  eventId: string;
  purpose: string;
  cargoNote: string;
  pickupAddress: string;
  destination: string;
  /** Extra info van Logistiek (F6.9); bij een rit van het team staat ze enkel bij de rit. */
  adminNote: string;
};

export function NewTripForm({
  initial,
  vehicles,
  groups,
  handoverNotify,
  events,
  drivers,
  onDone,
  onCancel,
  onRangeChange,
}: {
  initial: NewTripValues;
  vehicles: Array<{ id: string; name: string; needsVanDriver: boolean; needsDriver?: boolean }>;
  /** De posten en werkgroepen waarvoor de rit rijdt. */
  groups: Array<{ id: string; name: string }>;
  /** Wie er een mail krijgt bij het doorgeven (F4.8b); zie de zin onder het veld. */
  handoverNotify: TripHandoverMode;
  /** De evenementen rond deze periode, om de rit aan te hangen (A8). */
  events: TripEventOption[];
  drivers: DriverOption[];
  onDone: () => void;
  onCancel: () => void;
  /**
   * De gekozen uren, telkens ze veranderen. De planning tekent er het grijze
   * blok mee op het rooster; zonder dit blijft dat blok staan op wat je
   * oorspronkelijk sleepte terwijl je hier al iets anders koos.
   */
  onRangeChange?: (startAt: string, endAt: string) => void;
}) {
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [values, setValues] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  /**
   * Botste de vorige poging? Dan verschijnt er een tweede knop om ze toch door
   * te duwen. Pas dán, en niet meteen: een knop "toch inplannen" die er altijd
   * staat, wordt de knop waarop je klikt.
   */
  const [clashed, setClashed] = useState(false);
  /**
   * Heeft de gebruiker "Post kiest zelf de chauffeur" zelf al aangeraakt?
   *
   * Zolang niet, volgt dat veld de post waarvoor de rit rijdt (F4.17). Daarna
   * niet meer: wie het veld leegzet omdat Logistiek deze rit zelf doet, wil niet
   * dat het bij de volgende tik aan de postkeuze terugspringt.
   */
  const [assignedTouched, setAssignedTouched] = useState(false);
  /** Herhalen (F6.22). De weekdag volgt de startdag zolang het team er niet aan zat. */
  const [repeat, setRepeat] = useState<RepeatDraft>(() => defaultRepeatDraft(initial.startAt));
  const [weekdaysTouched, setWeekdaysTouched] = useState(false);

  function set<K extends keyof NewTripValues>(key: K, value: NewTripValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  /**
   * Wat er voorgesteld wordt in "Post kiest zelf de chauffeur" (F4.17): de post
   * waarvoor de rit rijdt.
   *
   * Een voorstel en geen dwang: het veld blijft leeg te zetten, want Logistiek
   * rijdt ook ritten voor een post zelf. Niet bij de kar (`needsVanDriver`), die
   * vraagt een goedgekeurde karchauffeur en dat blijft een keuze van Logistiek;
   * niet bij "Andere...", want dat is geen post op de site.
   */
  function suggestedGroup(groupId: string, vehicleId: string): string {
    const needsVanDriver = vehicles.find((vehicle) => vehicle.id === vehicleId)?.needsVanDriver ?? false;
    if (needsVanDriver || groupId === OTHER_REQUESTER) return '';
    return groupId;
  }

  function chooseGroup(groupId: string) {
    setValues((current) => ({
      ...current,
      groupId,
      assignedGroupId: assignedTouched
        ? current.assignedGroupId
        : suggestedGroup(groupId, current.vehicleId),
    }));
  }

  function chooseAssignedGroup(assignedGroupId: string) {
    setAssignedTouched(true);
    set('assignedGroupId', assignedGroupId);
  }

  /**
   * Van voertuig wisselen haalt een doorgegeven post weg zodra het de kar wordt.
   * Het veld verdwijnt dan namelijk van het scherm, en een keuze die je niet
   * meer ziet maar wel nog meegestuurd wordt, is een keuze die je niet gemaakt
   * hebt; de server weigert ze trouwens toch.
   */
  function chooseVehicle(vehicleId: string) {
    const needsVanDriver = vehicles.find((vehicle) => vehicle.id === vehicleId)?.needsVanDriver ?? false;
    setValues((current) => ({
      ...current,
      vehicleId,
      // Naar de kar: weg. Terug naar de auto: het voorstel komt terug zolang
      // niemand het veld zelf aanraakte, anders verdwijnt het bij een wissel
      // heen en weer zonder dat je het merkt.
      assignedGroupId: needsVanDriver
        ? ''
        : assignedTouched
          ? current.assignedGroupId
          : suggestedGroup(current.groupId, vehicleId),
    }));
  }

  useEffect(() => {
    if (weekdaysTouched) return;
    const weekday = weekdayOfLocal(values.startAt);
    if (weekday === null) return;
    setRepeat((current) =>
      current.weekdays.length === 1 && current.weekdays[0] === weekday
        ? current
        : { ...current, weekdays: [weekday] }
    );
  }, [values.startAt, weekdaysTouched]);

  // De uren terugmelden in een effect en niet in de setter: een `setState` van
  // de ouder oproepen binnen een updater draait tijdens de render van dit
  // formulier, en React klaagt daar terecht over ("Cannot update a component
  // while rendering a different component").
  const report = useRef(onRangeChange);
  report.current = onRangeChange;
  useEffect(() => {
    report.current?.(values.startAt, values.endAt);
  }, [values.startAt, values.endAt]);

  /** "Andere" gekozen, dus er hoort een naam bij. */
  const isOther = values.groupId === OTHER_REQUESTER;

  function save(allowOverlap = false) {
    setError(null);
    if (isOther && values.requesterName.trim() === '') {
      // Anders staat de rit als "Werkgroep" zonder naam in de planning, en dan
      // is "voor wie is dit" precies de vraag die je niet meer beantwoord krijgt.
      setError('Vul in voor wie deze rit rijdt, of kies een post uit de lijst.');
      return;
    }
    startTransition(async () => {
      const result = await unsentGuard.run(() => adminCreateTransportAction({
        allowOverlap,
        startAt: values.startAt,
        endAt: values.endAt,
        vehicleIds: values.vehicleId ? [values.vehicleId] : [],
        purpose: values.purpose,
        cargoNote: values.cargoNote,
        // De naam reist mee als momentopname, zoals bij een aanvraag van een
        // lid: verdwijnt het evenement later, dan blijft in de planning staan
        // waarvoor deze rit reed.
        eventId: values.eventId || null,
        eventName: events.find((event) => event.id === values.eventId)?.name ?? '',
        pickupAddress: values.pickupAddress,
        destination: values.destination,
        adminNote: values.adminNote,
        // Een herhaling (F6.22); `undefined` wanneer het vakje uit staat.
        repeat: repeatFromDraft(repeat) ?? undefined,
        // Er is geen ledennota bij een rit die het team zelf inplant: er is geen
        // lid dat er een schreef.
        note: '',
        // "Andere" wordt een werkgroep met een vrije naam en géén externe: enkel
        // een externe krijgt prijs, tarief en betaalstatus (`chargesRequester`),
        // en dat is niet wat "andere" hier betekent. Zie docs/design-decisions.md.
        groupId: isOther ? null : values.groupId || null,
        requesterType: isOther ? 'WERKGROEP' : 'INTERN',
        requesterName: isOther ? values.requesterName.trim() : null,
        driverId: values.driverId || null,
        assignedGroupId: values.assignedGroupId || null,
      }));
      if (result === UNSENT) return;
      if (result.ok) {
        // De actie meldt zelf wanneer de rit bewust over een andere ligt; dat is
        // een waarschuwing en geen fout, dus blijft ze staan tot je ze wegklikt.
        showToast({
          message: result.message ?? 'Rit ingepland.',
          variant: 'success',
          duration: result.warning ? 0 : undefined,
        });
        onDone();
      } else {
        setError(result.error);
        setClashed(result.code === 'OVERLAP');
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  }

  const chosenVehicle = vehicles.find((vehicle) => vehicle.id === values.vehicleId);

  return (
    <div className="grid gap-3">
      <div className="grid gap-3">
        {/* Geen <label> rond datum en uur samen: dan las de datum de waarde
            van de urenlijst mee (U1). Elk veld krijgt zijn eigen naam. */}
        <div className="grid gap-1 text-xs font-medium text-vtk-muted">
          <span>Start</span>
          <QuarterDateTime
            value={values.startAt}
            onChange={(value) => set('startAt', value)}
            dateLabel="Start"
            timeLabel="Startuur"
          />
        </div>
        <div className="grid gap-1 text-xs font-medium text-vtk-muted">
          <span>Einde</span>
          <QuarterDateTime
            value={values.endAt}
            onChange={(value) => set('endAt', value)}
            min={values.startAt}
            dateLabel="Einde"
            timeLabel="Einduur"
          />
        </div>
        {/* Het team mag een rit in het verleden invoeren, voor de administratie
            (F6.19). Dat gebeurt niet per ongeluk: dit zegt wat het betekent. */}
        {values.startAt && values.startAt < toDatetimeLocalValue(new Date()) ? (
          <p className="rounded-lg border border-vtk-navy/15 bg-vtk-paper px-3 py-2 text-xs text-vtk-body">
            Dit moment ligt in het verleden. De rit komt er toch in en telt mee in de statistieken; rond
            hem daarna af.
          </p>
        ) : null}
      </div>

      <RepeatFields
        draft={repeat}
        onChange={(next) => {
          if (next.weekdays !== repeat.weekdays) setWeekdaysTouched(true);
          setRepeat(next);
        }}
        startAt={values.startAt}
        endAt={values.endAt}
        vehicleId={values.vehicleId}
        inputClass={inputClass}
      />

      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        Voertuig
        <select
          value={values.vehicleId}
          onChange={(event) => chooseVehicle(event.target.value)}
          className={inputClass}
        >
          {vehicles.map((vehicle) => (
            <option key={vehicle.id} value={vehicle.id}>
              {vehicle.name}
            </option>
          ))}
        </select>
      </label>

      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        Voor welke post of werkgroep
        <select
          value={values.groupId}
          onChange={(event) => chooseGroup(event.target.value)}
          className={inputClass}
        >
          <option value="">Logistiek zelf</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
          {/* Onderaan en niet bovenaan: het is de uitzondering, en Logistiek
              rijdt meestal voor een post die gewoon in de lijst staat. */}
          <option value={OTHER_REQUESTER}>Andere...</option>
        </select>
      </label>

      {isOther ? (
        <label className="grid gap-1 text-xs font-medium text-vtk-muted">
          Voor wie dan
          <input
            type="text"
            value={values.requesterName}
            onChange={(event) => set('requesterName', event.target.value)}
            placeholder="bv. Alumni, een bevriende kring, de faculteit"
            className={inputClass}
            autoFocus
          />
        </label>
      ) : null}

      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        Chauffeur
        <select
          value={values.driverId}
          onChange={(event) => set('driverId', event.target.value)}
          className={inputClass}
        >
          <option value="">Nog geen</option>
          <DriverOptions
            drivers={drivers}
            current={null}
            needsVanDriver={chosenVehicle?.needsVanDriver ?? false}
          />
        </select>
      </label>

      {/* Doorgeven aan een post, die er zelf iemand op zet. Onder "Chauffeur"
          omdat het het antwoord is op dezelfde vraag: wie rijdt dit. Enkel bij
          de auto, want de kar vraagt een goedgekeurde karchauffeur en die keuze
          is niet aan de post; ze staat er dus niet in plaats van er te staan en
          te weigeren. */}
      {!(chosenVehicle?.needsVanDriver ?? false) && (chosenVehicle?.needsDriver ?? true) ? (
        <label className="grid gap-1 text-xs font-medium text-vtk-muted">
          Post kiest zelf de chauffeur
          <select
            value={values.assignedGroupId}
            onChange={(event) => chooseAssignedGroup(event.target.value)}
            className={inputClass}
          >
            <option value="">Logistiek regelt het</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
          {values.assignedGroupId ? (
            <span className="font-normal text-vtk-muted">{HANDOVER_HINTS[handoverNotify]}</span>
          ) : null}
        </label>
      ) : null}

      {/* Tussen "voor wie" en "waarvoor": het evenement is de koepel waar die
          twee onder hangen, en zo leest het formulier als één zin. Valt weg
          wanneer er in deze periode geen evenementen zijn; een keuzelijst met
          enkel "geen evenement" erin is een veld dat niets vraagt. */}
      {events.length > 0 ? (
        <TripEventSelect
          events={events}
          value={values.eventId}
          onChange={(eventId) => set('eventId', eventId)}
          className={inputClass}
        />
      ) : null}

      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        Waarvoor
        <input
          type="text"
          value={values.purpose}
          onChange={(event) => set('purpose', event.target.value)}
          placeholder="bv. Cantusmateriaal ophalen"
          className={inputClass}
        />
      </label>

      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        Lading
        <input
          type="text"
          value={values.cargoNote}
          onChange={(event) => set('cargoNote', event.target.value)}
          placeholder="bv. 20 bierbakken en 4 tafels"
          className={inputClass}
        />
      </label>

      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        Laadadres
        <input
          type="text"
          value={values.pickupAddress}
          onChange={(event) => set('pickupAddress', event.target.value)}
          className={inputClass}
        />
      </label>

      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        Bestemming
        <input
          type="text"
          value={values.destination}
          onChange={(event) => set('destination', event.target.value)}
          className={inputClass}
        />
      </label>

      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        Extra info van Logistiek
        <textarea
          rows={3}
          value={values.adminNote}
          onChange={(event) => set('adminNote', event.target.value)}
          placeholder="Staat bij de rit voor de chauffeur en de post; er vertrekt geen mail"
          className={inputClass}
        />
      </label>

      {error ? (
        <p role="alert" className="rounded-lg border border-vtk-danger-line bg-vtk-danger-soft px-3 py-2 text-sm text-vtk-danger">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" onClick={() => save()} disabled={pending}>
          {pending ? 'Inplannen...' : 'Rit inplannen'}
        </Button>
        {clashed ? (
          <Button type="button" size="sm" variant="danger" onClick={() => save(true)} disabled={pending}>
            Toch inplannen
          </Button>
        ) : null}
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="text-sm font-medium text-vtk-muted underline underline-offset-4"
        >
          Annuleren
        </button>
      </div>
    </div>
  );
}
