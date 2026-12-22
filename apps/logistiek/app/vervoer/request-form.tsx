'use client';

import { useId, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import { createVanBookingAction } from '@/app/actions/uitleen';
import { MAX_HELPERS } from '@/lib/uitleen';
import { useFormDraft } from '@/lib/use-form-draft';
import { EventPicker, type SelectableEvent } from '@/components/event-picker';
import {
  AddButton,
  CheckRow,
  Choice,
  Choices,
  Field,
  fieldClass,
  FieldGrid,
  FieldSet,
  FormActions,
  Section,
} from '@/components/kit';
import type { VehicleIcon } from '@/lib/vehicle-icon';
import { QuarterDateTime } from '@/components/quarter-datetime';
import {
  fieldClass as markMissing,
  firstMissing,
  invalidAttrs,
  focusField,
  type MissingField,
} from '@/lib/required-fields';
import type { RequesterOption } from '@/app/materiaal/event-fields';
import { DraftNotice, FormError, RequestMain } from '@/app/materiaal/form-parts';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

type VehicleOption = { id: string; name: string; icon: VehicleIcon };

export function VanRequestForm({
  locale,
  vehicles,
  groups,
  draftKey,
  events,
}: {
  locale: 'nl' | 'en';
  vehicles: VehicleOption[];
  groups: RequesterOption[];
  /** Zie ReservationForm: lokaal concept, per lid. */
  draftKey?: string;
  /** Evenementen om deze rit onder te hangen (A8). */
  events?: SelectableEvent[];
}) {
  const en = locale === 'en';
  const fieldId = useId();
  const errorId = `${fieldId}-error`;
  const router = useRouter();
  // Meerkeuze: een verhuis met de kar én de auto is één vraag. De eerste staat
  // aangevinkt, zodat de gewone aanvraag (één voertuig) even snel blijft.
  const [vehicleIds, setVehicleIds] = useState<string[]>(
    vehicles[0] ? [vehicles[0].id] : []
  );
  const toggleVehicle = (id: string) =>
    setVehicleIds((current) =>
      current.includes(id) ? current.filter((other) => other !== id) : [...current, id]
    );
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [purpose, setPurpose] = useState('');
  const [eventName, setEventName] = useState('');
  const [pickupAddress, setPickupAddress] = useState('');
  const [destination, setDestination] = useState('');
  // Eén lege rij om mee te beginnen: een knop "voeg een bijrijder toe" boven een
  // leeg blok laat mensen denken dat het verplicht is om er eerst een te maken.
  const [helpers, setHelpers] = useState<Array<{ name: string; phone: string }>>([
    { name: '', phone: '' },
  ]);
  function setHelper(index: number, value: { name: string; phone: string }) {
    setHelpers((current) => current.map((entry, i) => (i === index ? value : entry)));
  }
  const [contactPhone, setContactPhone] = useState('');
  const [notifyEmail, setNotifyEmail] = useState('');
  const [roundTrip, setRoundTrip] = useState(false);
  const [returnStartAt, setReturnStartAt] = useState('');
  const [returnEndAt, setReturnEndAt] = useState('');
  const [note, setNote] = useState('');
  // Namens welke post of werkgroep. Enkel een keuze wanneer het lid er meer dan
  // één heeft; anders leidt de server ze af, zoals bij een materiaalaanvraag.
  const [groupId, setGroupId] = useState(groups[0]?.id ?? '');
  const [eventLink, setEventLink] = useState({ eventId: '', createEvent: false });
  /**
   * Een gekozen evenement vult de naam in plaats van dat je ze opnieuw typt; zie
   * het materiaalformulier. Loskoppelen maakt het naamveld weer leeg, als er nog
   * de naam van dat evenement in stond: anders blijft het als een nieuw
   * evenement met dezelfde naam staan.
   */
  function chooseEvent(next: { eventId: string; createEvent: boolean }) {
    const previous = events?.find((entry) => entry.id === eventLink.eventId);
    setEventLink(next);
    const picked = events?.find((entry) => entry.id === next.eventId);
    if (picked) setEventName(picked.name);
    else if (!next.eventId && previous && previous.name === eventName) setEventName('');
  }
  const [error, setError] = useState<string | null>(null);
  /** Het eerste verplichte veld dat nog leeg is (R7). */
  const [missing, setMissing] = useState<MissingField | null>(null);
  const [pending, startTransition] = useTransition();

  const chosen = vehicles.filter((v) => vehicleIds.includes(v.id));

  // Zelfde lokale concept als bij materiaal: een rit aanvragen is korter, maar
  // een dichtgevallen tab kost evengoed alles.
  const draftValue = useMemo(
    () => ({
      vehicleIds,
      startAt,
      endAt,
      purpose,
      eventName,
      pickupAddress,
      destination,
      helpers,
      contactPhone,
      notifyEmail,
      roundTrip,
      returnStartAt,
      returnEndAt,
      note,
    }),
    [
      vehicleIds,
      startAt,
      endAt,
      purpose,
      eventName,
      pickupAddress,
      destination,
      helpers,
      contactPhone,
      notifyEmail,
      roundTrip,
      returnStartAt,
      returnEndAt,
      note,
    ]
  );
  const draft = useFormDraft<typeof draftValue>(
    draftKey ?? null,
    draftValue,
    Boolean(draftKey),
    (value) => value.purpose.trim() === '' && value.startAt === '' && value.endAt === ''
  );

  function restoreDraft() {
    const saved = draft.restore();
    if (!saved) return;
    setVehicleIds(saved.vehicleIds);
    setStartAt(saved.startAt);
    setEndAt(saved.endAt);
    setPurpose(saved.purpose);
    setEventName(saved.eventName);
    setPickupAddress(saved.pickupAddress);
    setDestination(saved.destination);
    // Een ouder concept (van vóór V2) draagt geen `helpers`; dan blijft de ene
    // lege rij staan in plaats van de lijst leeg te maken.
    if (Array.isArray(saved.helpers)) setHelpers(saved.helpers);
    setContactPhone(saved.contactPhone);
    setNotifyEmail(saved.notifyEmail);
    setRoundTrip(saved.roundTrip);
    setReturnStartAt(saved.returnStartAt);
    setReturnEndAt(saved.returnEndAt);
    setNote(saved.note);
  }

  /** Wie het aangewezen veld invult, hoeft de rode rand niet tot de volgende poging te zien. */
  function clearMissing(name: string) {
    if (missing?.name !== name) return;
    setMissing(null);
    setError(null);
  }

  function submit() {
    setError(null);
    // Eerst zeggen wat er ontbreekt (R7), in de volgorde van het scherm. De knop
    // stond vroeger uitgeschakeld, en dat is geen feedback maar een raadsel.
    const missingField = firstMissing([
      {
        name: 'purpose',
        ok: Boolean(purpose.trim()),
        message: en ? 'Describe what the trip is for.' : 'Beschrijf waarvoor de rit dient.',
      },
      // Wie "Bewaar het als evenement" aanvinkt en de naam daarna weer wist, ziet
      // het vakje niet meer; zonder naam deed het stil niets (F6.14).
      {
        name: 'eventName',
        ok: !eventLink.createEvent || Boolean(eventName.trim()),
        message: en ? 'Fill in the name of the new event.' : 'Vul de naam van het nieuwe evenement in.',
      },
      { name: 'startAt', ok: Boolean(startAt), message: en ? 'Fill in the start.' : 'Vul in wanneer de rit begint.' },
      { name: 'endAt', ok: Boolean(endAt), message: en ? 'Fill in the end.' : 'Vul in wanneer de rit eindigt.' },
      {
        name: 'returnStartAt',
        ok: !roundTrip || Boolean(returnStartAt),
        message: en ? 'Fill in the return trip.' : 'Vul de terugrit in.',
      },
      {
        name: 'returnEndAt',
        ok: !roundTrip || Boolean(returnEndAt),
        message: en ? 'Fill in the return trip.' : 'Vul de terugrit in.',
      },
      {
        name: 'vehicle',
        ok: vehicleIds.length > 0,
        message: en ? 'Pick a vehicle.' : 'Kies een voertuig.',
      },
    ]);
    setMissing(missingField);
    if (missingField) {
      setError(missingField.message);
      focusField(missingField.name);
      return;
    }
    startTransition(async () => {
      const result = await unsentGuard.run(() => createVanBookingAction({
        vehicleIds,
        startAt,
        endAt,
        purpose,
        eventName,
        pickupAddress,
        destination,
        helpers,
        contactPhone,
        notifyEmail,
        groupId: groupId || null,
        eventId: eventLink.eventId || null,
        createEvent: eventLink.createEvent,
        note,
        returnStartAt: roundTrip ? returnStartAt : undefined,
        returnEndAt: roundTrip ? returnEndAt : undefined,
      }));
      if (result === UNSENT) return;
      if (result.ok) {
        draft.clear();
        router.push(result.eventCreated ? '/reservaties?aangevraagd=1&evenement=1' : '/reservaties?aangevraagd=1');
      } else {
        setError(result.error);
      }
    });
  }

  const optional = en ? 'optional' : 'optioneel';

  return (
    <RequestMain onEdit={clearMissing}>
      {draft.found ? (
        <DraftNotice
          title={en ? 'You had a trip in progress' : 'Je had een rit in opbouw'}
          savedAt={draft.savedAt}
          onRestore={restoreDraft}
          onDiscard={draft.discard}
          locale={locale}
        />
      ) : null}

      <Section title={en ? 'What is it for?' : 'Waarvoor is het?'}>
        <FieldGrid>
          <Field
            label={en ? 'What is the trip for?' : 'Waarvoor dient de rit?'}
            span="full"
            error={missing?.name === 'purpose' ? <span aria-hidden>{missing.message}</span> : null}
          >
            <input
              type="text"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder={en ? 'E.g. collect equipment for the 24-hour run' : 'Bv. materiaal ophalen voor de 24 urenloop'}
              data-field="purpose"
              aria-required="true"
              {...invalidAttrs('purpose', missing, errorId)}
              className={markMissing(fieldClass, 'purpose', missing)}
            />
          </Field>
          {/* Enkel wie de kiezer niet krijgt (een externe heeft geen
              evenementen), tikt de naam in een los veld (L5). */}
          {events ? (
            <EventPicker
              events={events}
              eventId={eventLink.eventId}
              createEvent={eventLink.createEvent}
              onChange={chooseEvent}
              locale={locale}
              newEventName={eventName}
              nameField={{ value: eventName, onChange: setEventName, invalid: missing?.name === 'eventName' }}
            />
          ) : (
            <Field label={en ? 'Event' : 'Evenement'} optional={optional}>
              <input
                type="text"
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                data-field="eventName"
                {...invalidAttrs('eventName', missing, errorId)}
                className={markMissing(fieldClass, 'eventName', missing)}
              />
            </Field>
          )}
          {groups.length > 1 ? (
            <Field label={en ? 'On behalf of' : 'Namens'}>
              <select value={groupId} onChange={(event) => setGroupId(event.target.value)} className={fieldClass}>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
        </FieldGrid>
      </Section>

      <Section title={en ? 'When?' : 'Wanneer?'}>
        <div className="grid gap-4">
          <FieldGrid>
            <Moment
              label={en ? 'From' : 'Van'}
              timeLabel={en ? 'Start time' : 'Startuur'}
              name="startAt"
              value={startAt}
              onChange={setStartAt}
              missing={missing}
              errorId={errorId}
            />
            <Moment
              label={en ? 'Until' : 'Tot'}
              timeLabel={en ? 'End time' : 'Einduur'}
              name="endAt"
              value={endAt}
              min={startAt}
              onChange={setEndAt}
              missing={missing}
              errorId={errorId}
            />
          </FieldGrid>
          <CheckRow
            checked={roundTrip}
            onChange={(e) => setRoundTrip(e.target.checked)}
            label={en ? 'I also need a return trip' : 'Ik heb ook een terugrit nodig'}
            note={
              roundTrip
                ? en
                  ? 'The vehicle is free in between, so this becomes two trips in one request. Logistics decides on both at once.'
                  : 'Tussenin is het voertuig vrij, dus dit worden twee ritten in één aanvraag. Logistiek beslist over allebei tegelijk.'
                : null
            }
          />
          {roundTrip ? (
            <FieldGrid>
              <Moment
                label={en ? 'Back: from' : 'Terug: van'}
                timeLabel={en ? 'Return start time' : 'Startuur terugrit'}
                name="returnStartAt"
                value={returnStartAt}
                min={endAt}
                onChange={setReturnStartAt}
                missing={missing}
                errorId={errorId}
              />
              <Moment
                label={en ? 'Back: until' : 'Terug: tot'}
                timeLabel={en ? 'Return end time' : 'Einduur terugrit'}
                name="returnEndAt"
                value={returnEndAt}
                min={returnStartAt}
                onChange={setReturnEndAt}
                missing={missing}
                errorId={errorId}
              />
            </FieldGrid>
          ) : null}
        </div>
      </Section>

      <Section title={en ? 'What do you need?' : 'Wat heb je nodig?'}>
        <div className="grid gap-5">
          {/* Meerdere voertuigen kiezen is met opzet mogelijk (zie
              docs/design-decisions.md, § Meerdere voertuigen: één aanvraag, N
              boekingen), dus dit blijven checkboxen en geen radiogroep. Zodra het
              er meer dan één is, somt een regel ze bij naam op (T12). */}
          <FieldSet
            legend={en ? 'Vehicle' : 'Voertuig'}
            hint={
              <span aria-live="polite">
                {chosen.length > 1
                  ? en
                    ? `${chosen.length} vehicles selected: ${chosen.map((v) => v.name).join(', ')}. They are decided together.`
                    : `${chosen.length} voertuigen geselecteerd: ${chosen.map((v) => v.name).join(', ')}. Ze worden samen beslist.`
                  : en
                    ? 'You can pick more than one; they are decided together.'
                    : 'Je kan er meerdere kiezen; ze worden samen beslist.'}
              </span>
            }
          >
            <div data-field="vehicle" tabIndex={-1} className="rounded-[14px]">
              <Choices>
                {vehicles.map((v) => (
                  <Choice
                    key={v.id}
                    type="checkbox"
                    icon={v.icon}
                    title={v.name}
                    name="vehicle"
                    value={v.id}
                    checked={vehicleIds.includes(v.id)}
                    onChange={() => toggleVehicle(v.id)}
                    {...invalidAttrs('vehicle', missing, errorId)}
                  />
                ))}
              </Choices>
            </div>
            {missing?.name === 'vehicle' ? (
              <p className="kit-field-error" aria-hidden>
                {missing.message}
              </p>
            ) : null}
          </FieldSet>
          <FieldGrid>
            <Field label={en ? 'Loading address' : 'Laadadres'} optional={optional}>
              <input
                type="text"
                value={pickupAddress}
                onChange={(e) => setPickupAddress(e.target.value)}
                className={fieldClass}
              />
            </Field>
            <Field label={en ? 'Destination' : 'Bestemming'} optional={optional}>
              <input
                type="text"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                className={fieldClass}
              />
            </Field>
          </FieldGrid>
          {/* V2: één rij per bijrijder, met een eigen nummer. Twee bijrijders met
              elk hun gsm pasten niet in de twee losse velden die hier stonden, en
              de chauffeur belde dan de aanvrager om het tweede nummer te vragen.
              Ze mogen ook later nog: bij de rit staat dezelfde lijst. */}
          <FieldSet
            legend={
              <>
                {en ? 'Co-drivers you provide' : 'Bijrijders die je voorziet'} <small>({optional})</small>
              </>
            }
            hint={
              en
                ? 'You or a colleague from your post can still add or change them later, on the trip itself.'
                : 'Jij of een collega van je post kan ze later nog toevoegen of wijzigen, bij de rit zelf.'
            }
          >
            <div className="grid gap-2.5">
              {helpers.map((helper, index) => (
                <div key={index} className="grid gap-2 @md:grid-cols-2">
                  <input
                    type="text"
                    value={helper.name}
                    onChange={(e) => setHelper(index, { ...helper, name: e.target.value })}
                    placeholder={en ? `Name ${index + 1}` : `Naam ${index + 1}`}
                    aria-label={en ? `Co-driver ${index + 1}: name` : `Bijrijder ${index + 1}: naam`}
                    className={fieldClass}
                  />
                  <input
                    type="tel"
                    value={helper.phone}
                    onChange={(e) => setHelper(index, { ...helper, phone: e.target.value })}
                    placeholder="+32 4.."
                    aria-label={en ? `Co-driver ${index + 1}: phone` : `Bijrijder ${index + 1}: telefoon`}
                    className={fieldClass}
                  />
                </div>
              ))}
              {helpers.length < MAX_HELPERS ? (
                <AddButton onClick={() => setHelpers([...helpers, { name: '', phone: '' }])}>
                  {en ? 'Another co-driver' : 'Nog een bijrijder'}
                </AddButton>
              ) : null}
            </div>
          </FieldSet>
        </div>
      </Section>

      <Section title={en ? 'How do we reach you?' : 'Hoe bereiken we je?'}>
        <div className="grid gap-4">
          <FieldGrid>
            <Field
              label={en ? 'Your phone number' : 'Jouw telefoonnummer'}
              optional={optional}
              hint={
                en
                  ? 'The driver calls this number if something changes on the road.'
                  : 'De chauffeur belt dit nummer wanneer er onderweg iets wijzigt.'
              }
            >
              <input
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+32 4.."
                className={fieldClass}
              />
            </Field>
            <Field
              label={en ? 'Email in copy' : 'E-mail in kopie'}
              optional={optional}
              hint={
                en
                  ? 'Gets every mail about this trip. Separate addresses with a comma.'
                  : 'Krijgt elke mail over deze rit. Splits adressen met een komma.'
              }
            >
              {/* `multiple`: meerdere adressen mogen, gescheiden door een komma
                  (T13). Zonder dat attribuut weigert de browser de tweede al voor
                  de server ze ziet. */}
              <input
                type="email"
                multiple
                value={notifyEmail}
                onChange={(e) => setNotifyEmail(e.target.value)}
                placeholder="logistiek.existenz@vtk.be, sarah@vtk.be"
                className={fieldClass}
              />
            </Field>
          </FieldGrid>
          <Field label="Extra info" optional={optional}>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={fieldClass} />
          </Field>
          <FormError id={errorId}>{error}</FormError>
          <FormActions>
            <Button type="button" size="lg" onClick={submit} disabled={pending}>
              {pending ? (en ? 'Submitting...' : 'Indienen...') : en ? 'Request trip' : 'Rit aanvragen'}
            </Button>
          </FormActions>
        </div>
      </Section>
    </RequestMain>
  );
}

/**
 * Een datum en een kwartier onder één opschrift. Ritten worden op het kwartier
 * gepland en de server weigert een ander tijdstip, dus staan er ook enkel
 * kwartieren in de lijst. Geen `Field`: een `<label>` hoort bij één bediening.
 */
function Moment({
  label,
  timeLabel,
  name,
  value,
  min,
  onChange,
  missing,
  errorId,
}: {
  label: string;
  timeLabel: string;
  name: string;
  value: string;
  min?: string;
  onChange: (value: string) => void;
  missing: MissingField | null;
  errorId: string;
}) {
  const invalid = missing?.name === name;
  return (
    <div className="kit-field">
      <span className="kit-field-label" aria-hidden>
        {label}
      </span>
      <QuarterDateTime
        dateLabel={label}
        timeLabel={timeLabel}
        value={value}
        min={min || undefined}
        onChange={onChange}
        dataField={name}
        invalid={invalid}
        required
        describedBy={invalid ? errorId : undefined}
        className={markMissing(fieldClass, name, missing)}
      />
      {/* Een schermlezer hoort dit al via `errorId`, de melding bij de knop. */}
      {invalid ? (
        <p className="kit-field-error" aria-hidden>
          {missing?.message}
        </p>
      ) : null}
    </div>
  );
}
