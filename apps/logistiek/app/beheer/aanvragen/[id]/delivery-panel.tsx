'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import { InfoTip } from '@vtk/ui/info-tip';
import type { UitleenTransportBookingStatus } from '@prisma/client';
import { createTransportForReservationAction } from '@/app/actions/beheer';
import { useToast } from '@vtk/ui/toast';
import {
  ActionButton,
  Choice,
  Choices,
  DateTile,
  Field,
  FieldGrid,
  fieldClass,
  FieldSet,
  FormActions,
  Group,
  GroupTitle,
  Meta,
  Panel,
  Quiet,
  Row,
  Section,
  Tile,
} from '@/components/kit';
import { VanStatusBadge } from '@/components/status-badge';
import { QuarterDateTime } from '@/components/quarter-datetime';
import { tileDay } from '@/lib/kit-dates';
import { vehicleIconName } from '@/lib/vehicle-icon';
import { formatDateTime } from '@/lib/uitleen';
import { materialListNote } from '@/lib/material-list-link';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

/**
 * "Levering nodig" doorschuiven naar een echte rit.
 *
 * Het vinkje stond hier als één regel tussen de gegevens en deed verder niets:
 * er kwam geen rit van, dus het vervoerbeheer wist van niets en de levering
 * bestond enkel in het hoofd van wie die regel opmerkte. Deze knop maakt er de
 * rit van, voorgevuld met wat de aanvraag al weet.
 *
 * Voertuig en adressen vult Logistiek zelf aan: een lid dat materiaal aanvraagt
 * weet niet welk voertuig vrij is, en het laadadres is de loods en niet iets wat
 * het lid invult.
 */
type Trip = {
  id: string;
  status: UitleenTransportBookingStatus;
  startAt: Date;
  endAt: Date;
  tripLeg: string | null;
  vehicle: { nameNl: string };
};

type VehicleOption = { id: string; name: string };

export function DeliveryPanel({
  reservationId,
  deliveryNote,
  trips,
  vehicles,
  initial,
}: {
  reservationId: string;
  deliveryNote: string | null;
  trips: Trip[];
  vehicles: VehicleOption[];
  initial: {
    startAt: string;
    endAt: string;
    returnStartAt: string;
    returnEndAt: string;
    purpose: string;
    eventName: string;
    destination: string;
    contactPhone: string;
    notifyEmail: string;
    note: string;
  };
}) {
  const router = useRouter();
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const [vehicleIds, setVehicleIds] = useState<string[]>(vehicles[0] ? [vehicles[0].id] : []);
  const [startAt, setStartAt] = useState(initial.startAt);
  const [endAt, setEndAt] = useState(initial.endAt);
  // Een levering is bijna altijd heen én terug: het materiaal moet ook weer
  // opgehaald worden. De terugrit staat daarom voorgevuld op de terugbrengdag.
  const [roundTrip, setRoundTrip] = useState(Boolean(initial.returnStartAt));
  const [returnStartAt, setReturnStartAt] = useState(initial.returnStartAt);
  const [returnEndAt, setReturnEndAt] = useState(initial.returnEndAt);
  const [purpose, setPurpose] = useState(initial.purpose);
  // De lading staat voorgevuld met de link naar deze aanvraag. Dat is waar de
  // materiaallijst staat, en zonder die link zoekt wie de rit later openslaat
  // (de transportverantwoordelijke, de chauffeur) hem terug via de naam van de
  // aanvrager. Weghalen mag: het is een voorstel, geen vast veld.
  const [cargoNote, setCargoNote] = useState(materialListNote(reservationId));
  const [pickupAddress, setPickupAddress] = useState('');
  const [destination, setDestination] = useState(initial.destination);
  const [contactPhone, setContactPhone] = useState(initial.contactPhone);
  const [note, setNote] = useState(initial.note);

  const toggleVehicle = (id: string) =>
    setVehicleIds((current) =>
      current.includes(id) ? current.filter((other) => other !== id) : [...current, id]
    );

  function submit() {
    startTransition(async () => {
      const result = await unsentGuard.run(() => createTransportForReservationAction(reservationId, {
        vehicleIds,
        startAt,
        endAt,
        returnStartAt: roundTrip ? returnStartAt : undefined,
        returnEndAt: roundTrip ? returnEndAt : undefined,
        purpose,
        cargoNote,
        eventName: initial.eventName,
        pickupAddress,
        destination,
        contactPhone,
        notifyEmail: initial.notifyEmail,
        note,
      }));
      if (result === UNSENT) return;
      if (result.ok) {
        showToast({ message: result.message ?? 'Rit aangemaakt.', variant: 'success' });
        setOpen(false);
        router.refresh();
      } else {
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  }

  if (open) {
    return (
      <Section
        id="levering"
        title="Levering: rit aanmaken"
        note={deliveryNote || undefined}
        info={
          <InfoTip label="Wat er met de rit gebeurt">
            <p>
              De rit komt op naam van de aanvrager en staat op &ldquo;aangevraagd&rdquo;. Keur ze daarna goed bij
              Transport: daar gebeurt de botsingscontrole per voertuig en kies je de betaalwijze en de chauffeur.
            </p>
          </InfoTip>
        }
      >
        <div className="grid gap-5">
          <FieldSet legend="Voertuig">
            <Choices>
              {vehicles.map((vehicle) => (
                <Choice
                  key={vehicle.id}
                  type="checkbox"
                  icon={vehicleIconName({ code: vehicle.name })}
                  title={vehicle.name}
                  checked={vehicleIds.includes(vehicle.id)}
                  onChange={() => toggleVehicle(vehicle.id)}
                />
              ))}
            </Choices>
          </FieldSet>

          <FieldGrid>
            <TripMoment label="Heen: van" timeLabel="Heen: startuur" value={startAt} onChange={setStartAt} />
            <TripMoment label="Heen: tot" timeLabel="Heen: einduur" value={endAt} min={startAt} onChange={setEndAt} />
          </FieldGrid>
          <label className="flex min-h-6 items-center gap-2.5 text-sm font-semibold text-vtk-ink">
            <input
              type="checkbox"
              checked={roundTrip}
              onChange={(event) => setRoundTrip(event.target.checked)}
              className="h-5 w-5"
            />
            Ook terug ophalen
          </label>
          {roundTrip ? (
            <FieldGrid>
              <TripMoment
                label="Terug: van"
                timeLabel="Terug: startuur"
                value={returnStartAt}
                min={endAt}
                onChange={setReturnStartAt}
              />
              <TripMoment
                label="Terug: tot"
                timeLabel="Terug: einduur"
                value={returnEndAt}
                min={returnStartAt}
                onChange={setReturnEndAt}
              />
            </FieldGrid>
          ) : null}

          <FieldGrid>
            <Field label="Waarvoor dient de rit?">
              <input
                type="text"
                value={purpose}
                onChange={(event) => setPurpose(event.target.value)}
                className={fieldClass}
              />
            </Field>
            <Field label="Lading">
              <input
                type="text"
                value={cargoNote}
                onChange={(event) => setCargoNote(event.target.value)}
                placeholder="Wat moet er mee?"
                className={fieldClass}
              />
            </Field>
            <Field label="Laadadres">
              <input
                type="text"
                value={pickupAddress}
                onChange={(event) => setPickupAddress(event.target.value)}
                placeholder="Bv. de loods"
                className={fieldClass}
              />
            </Field>
            <Field label="Bestemming">
              <input
                type="text"
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
                placeholder="Bv. Alma 2"
                className={fieldClass}
              />
            </Field>
            <Field label="Telefoon van de aanvrager">
              <input
                type="tel"
                value={contactPhone}
                onChange={(event) => setContactPhone(event.target.value)}
                placeholder="+32 4.."
                className={fieldClass}
              />
            </Field>
            <Field label="Extra info" span="full">
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                className={fieldClass}
              />
            </Field>
          </FieldGrid>

          <FormActions>
            <Button
              type="button"
              onClick={submit}
              disabled={pending || vehicleIds.length === 0 || !startAt || !endAt || !purpose.trim()}
            >
              {pending ? 'Aanmaken...' : 'Rit aanmaken'}
            </Button>
            <ActionButton variant="light" onClick={() => setOpen(false)}>
              Annuleren
            </ActionButton>
          </FormActions>
        </div>
      </Section>
    );
  }

  return (
    <Group id="levering" labelledBy="levering-titel">
      <GroupTitle id="levering-titel" title="Levering" />
      <Panel>
        {trips.length === 0 ? (
          <Row
            lead={<Tile icon="van" tone="yellow" />}
            title="Nog geen rit"
            meta={
              <Meta icon="note">
                {deliveryNote || 'Het lid vinkte "Levering nodig" aan, zonder verdere details.'}
              </Meta>
            }
            side={
              <span className="md:ml-auto">
                <ActionButton variant="light" size="small" icon="plus" onClick={() => setOpen(true)}>
                  Rit aanmaken
                </ActionButton>
              </span>
            }
          />
        ) : (
          trips.map((trip) => (
            <Row
              key={trip.id}
              href={`/beheer/vervoer?rit=${trip.id}`}
              lead={<DateTile day={tileDay(trip.startAt, 'nl', { top: 'month' })} />}
              title={trip.tripLeg ? (trip.tripLeg === 'HEEN' ? 'Heen' : 'Terug') : 'Rit'}
              meta={
                <>
                  <Meta icon="clock" strong>
                    {formatDateTime(trip.startAt)} tot {formatDateTime(trip.endAt)}
                  </Meta>
                  <Meta icon={vehicleIconName({ code: trip.vehicle.nameNl })}>{trip.vehicle.nameNl}</Meta>
                </>
              }
              side={<VanStatusBadge status={trip.status} />}
            />
          ))
        )}
      </Panel>
      {trips.length > 0 && deliveryNote ? (
        <Quiet>
          <span className="font-semibold text-vtk-ink">Gevraagd:</span> {deliveryNote}
        </Quiet>
      ) : null}
    </Group>
  );
}

/** Datum en uur onder één kop; geen `<label>` errond, want het zijn twee velden. */
function TripMoment({
  label,
  timeLabel,
  value,
  min,
  onChange,
}: {
  label: string;
  timeLabel: string;
  value: string;
  min?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="kit-field">
      <span className="kit-field-label">{label}</span>
      {/* Ritten worden op het kwartier gepland en de server weigert een ander
          tijdstip, dus staan er ook enkel kwartieren in de lijst. */}
      <QuarterDateTime
        dateLabel={label}
        timeLabel={timeLabel}
        value={value}
        min={min || undefined}
        onChange={onChange}
      />
    </div>
  );
}
