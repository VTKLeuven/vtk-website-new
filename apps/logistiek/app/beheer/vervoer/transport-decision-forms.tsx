'use client';

import { useState } from 'react';

import type { UitleenRequesterType } from '@prisma/client';
import { Choice, Choices, Field, FieldGrid, FieldSet, Notice, fieldClass } from '@/components/kit';
import { SaveForm } from '@/components/ui/save-form';
import { QuarterDateTime } from '@/components/quarter-datetime';
import { chargesRequester } from '@/lib/uitleen';
import { approveTransportAction, rejectTransportAction } from '@/app/actions/beheer';
import type { DriverOption } from '@/lib/uitleen-server';
import { DriverOptions } from './driver-select';
import { RejectReasonField } from '@/components/reject-reason-field';

const APPROVE_ERRORS = {
  MODE_REQUIRED: 'Kies hoe er betaald wordt.',
  NOT_FOUND: 'Rit niet gevonden.',
  NOT_REQUESTED: 'Deze rit is al beslist.',
  NOT_A_DRIVER: 'Deze persoon staat niet in de chauffeurslijst.',
  TIME_INVALID: 'Vul een geldig begin- en einduur in.',
  TIME_ORDER: 'Het einduur ligt voor het beginuur.',
  TIME_QUARTER: 'Kies uren op het kwartier (bv. 14:00, 14:15).',
  SELF_OVERLAP: 'De heen- en terugrit overlappen elkaar.',
  // OVERLAP komt bewust niet in deze lijst: de actie stuurt zelf een zin mee met
  // de rit waarmee het botst, en die is bruikbaarder dan "voertuig bezet".
};

const REJECT_ERRORS = {
  NOTE_REQUIRED: 'Geef een reden mee; het lid ziet die bij de rit.',
  NOT_FOUND: 'Rit niet gevonden.',
  NOT_REQUESTED: 'Deze rit is al beslist.',
};

export type DecisionLeg = {
  id: string;
  /** Voorgevuld met de gevraagde uren, als datetime-local-waarde. */
  startAt: string;
  endAt: string;
  label: string | null;
};

export function TransportDecisionForms({
  bookingId,
  legs,
  drivers,
  pricingIsPerKm,
  requesterType,
  needsDriver = true,
  needsVanDriver = false,
  sameDayBookings = [],
  driverNotes,
}: {
  bookingId: string;
  /** De rit zelf, of beide helften van een heen-en-terugaanvraag. */
  legs: DecisionLeg[];
  drivers: DriverOption[];
  pricingIsPerKm: boolean;
  /** R4: enkel externen betalen, dus enkel zij krijgen een betaalwijze. */
  requesterType: UitleenRequesterType;
  /** Rijdt Logistiek dit voertuig? De bakfiets neemt de aanvrager zelf mee. */
  needsDriver?: boolean;
  needsVanDriver?: boolean;
  /** Andere goedgekeurde ritten met datzelfde voertuig die dag, om naar te schuiven. */
  sameDayBookings?: string[];
  /**
   * Hoe elke chauffeur bij deze rit past, achter zijn naam in de keuzelijst.
   * Hier en niet als knop "Kies" in het paneel: bij een aanvraag kies je de
   * chauffeur bij het goedkeuren, en een chauffeur die je ernaast toewijst, zou
   * het goedkeuren met een lege keuzelijst weer wissen.
   */
  driverNotes?: Record<string, string>;
}) {
  // Meerdere ritten in één aanvraag: heen en terug (V12), meerdere voertuigen
  // (V1), of allebei. Standaard beslist het team over alles samen; wie enkel
  // deze rit wil vastleggen, zegt dat expliciet (T2).
  const multiple = legs.length > 1;
  const [separate, setSeparate] = useState(false);
  const decidingAll = multiple && !separate;
  // Een post of werkgroep betaalt niets (R4), dus de keuze tussen online en ter
  // plaatse betalen is daar zinloos.
  const charged = chargesRequester(requesterType);

  return (
    // Naast elkaar zolang er plaats is (de lijst), onder elkaar in de smalle
    // inspector van de planning. Goedkeuren krijgt de ruimte, afwijzen de rest.
    <div className="flex flex-wrap gap-x-10 gap-y-6 border-t border-vtk-navy/10 pt-5">
      <SaveForm
        action={approveTransportAction}
        submitLabel={decidingAll ? `Alle ${legs.length} ritten goedkeuren` : 'Goedkeuren'}
        savingLabel="Goedkeuren..."
        savedMessage={
          decidingAll ? 'Alle ritten van deze aanvraag goedgekeurd.' : 'Rit goedgekeurd.'
        }
        errorMessages={APPROVE_ERRORS}
        className="grid min-w-0 flex-[2_1_320px] content-start gap-4"
      >
        {(state) => (
          <>
            <input type="hidden" name="bookingId" value={bookingId} />
            <input type="hidden" name="scope" value={separate ? 'single' : 'group'} />
            <p className="kit-card-title">Goedkeuren</p>

            {/* Heen en terug apart kunnen beslissen (T2): soms kan de heenrit wel en
                moet de terugrit nog verschuiven. Standaard uit, want heen zonder
                terug laat iemand ter plaatse staan. */}
            {multiple ? (
              <label className="flex items-start gap-2.5 text-sm font-medium text-vtk-ink">
                <input
                  type="checkbox"
                  checked={separate}
                  onChange={(event) => setSeparate(event.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--emphasis)]"
                />
                <span>
                  Enkel deze rit beslissen
                  <span className="kit-field-hint mt-0.5 block font-normal">
                    De andere {legs.length - 1} rit{legs.length - 1 > 1 ? 'ten' : ''} van deze aanvraag
                    {legs.length - 1 > 1 ? ' blijven' : ' blijft'} openstaan. Let op dat de aanvrager
                    niet zonder terugrit valt.
                  </span>
                </span>
              </label>
            ) : null}

            {sameDayBookings.length > 0 ? (
              <Notice size="small" icon="alert" title="Dit voertuig staat die dag al vast:">
                <ul className="grid gap-0.5">
                  {sameDayBookings.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </Notice>
            ) : null}

            {/* De uren staan in het formulier, niet vast: twee aanvragen voor dezelfde
                kar passen vaak samen na een halfuur schuiven. */}
            {(separate ? legs.filter((leg) => leg.id === bookingId) : legs).map((leg) => (
              <FieldGrid key={leg.id}>
                {leg.label ? (
                  <p className="kit-block-title kit-field" data-span="full">
                    {leg.label}
                  </p>
                ) : null}
                {/* Geen `Field` (een <label>) rond datum en uur samen: dan heette de
                    datum "Van 14:00" (U1). Elk veld krijgt zijn eigen naam. */}
                <div className="kit-field">
                  <span className="kit-field-label">Van</span>
                  <QuarterDateTime
                    name={`startAt-${leg.id}`}
                    defaultValue={leg.startAt}
                    dateLabel={leg.label ? `${leg.label}: van` : 'Van'}
                    timeLabel={leg.label ? `${leg.label}: startuur` : 'Startuur'}
                    className={fieldClass}
                  />
                </div>
                <div className="kit-field">
                  <span className="kit-field-label">Tot</span>
                  <QuarterDateTime
                    name={`endAt-${leg.id}`}
                    defaultValue={leg.endAt}
                    dateLabel={leg.label ? `${leg.label}: tot` : 'Tot'}
                    timeLabel={leg.label ? `${leg.label}: einduur` : 'Einduur'}
                    className={fieldClass}
                  />
                </div>
              </FieldGrid>
            ))}
            <p className="kit-field-hint -mt-2">
              Verschoven uren worden meteen de uren van de rit; de wijziging komt in de historiek.
            </p>

            <FieldGrid>
              {/* Bij een voertuig dat de aanvrager zelf meeneemt, hoort geen
                  chauffeur; de keuzelijst helemaal weglaten zou het team wel het
                  recht ontnemen er alsnog iemand op te zetten, dus enkel het lege
                  antwoord verandert van betekenis (T13). */}
              <Field label="Chauffeur" optional={needsDriver ? 'optioneel, kan later' : 'niet nodig voor dit voertuig'}>
                <select name="driverId" className={fieldClass} defaultValue="">
                  <option value="">{needsDriver ? 'Nog geen chauffeur' : 'Geen chauffeur nodig'}</option>
                  <DriverOptions drivers={drivers} needsVanDriver={needsVanDriver} notes={driverNotes} />
                </select>
              </Field>
              <Field label="Nota voor het lid" optional="optioneel">
                <input type="text" name="adminNote" className={fieldClass} />
              </Field>
              {charged ? (
                <FieldSet
                  legend="Betaalwijze"
                  span="full"
                  hint={
                    pricingIsPerKm
                      ? 'De prijs wordt pas bekend na de rit (per km); online betalen kan na het afronden.'
                      : undefined
                  }
                >
                  <Choices>
                    <Choice
                      icon="link"
                      title="Online betalen"
                      note="Betaallink voor het lid"
                      name="paymentMode"
                      value="ONLINE"
                      defaultChecked={!pricingIsPerKm}
                    />
                    <Choice
                      icon="euro"
                      title="Ter plaatse betalen"
                      note="Cash of Payconiq"
                      name="paymentMode"
                      value="OFFLINE"
                      defaultChecked={pricingIsPerKm}
                    />
                  </Choices>
                </FieldSet>
              ) : null}
            </FieldGrid>
            {charged ? null : (
              // `approveTransportAction` weigert met MODE_REQUIRED zonder betaalwijze.
              // Enkel de radiogroep verbergen zou een interne rit dus onbeslisbaar
              // maken; OFFLINE is hier de betekenisloze maar veilige waarde, want er
              // volgt geen betaallink en de knop "Markeer als betaald" is voor een
              // interne aanvrager toch verborgen. Laat deze input dus staan.
              <input type="hidden" name="paymentMode" value="OFFLINE" />
            )}

            {/* Pas ná een geweigerde botsing: altijd tonen zou dit vinkje tot
                standaarduitrusting maken, en dan remt de weigering niets meer. */}
            {state.status === 'error' && state.code === 'OVERLAP' ? (
              <Notice size="small" tone="danger" icon="alert">
                <label className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    name="allowOverlap"
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--emphasis)]"
                  />
                  <span>
                    <strong>Toch goedkeuren</strong>
                    <span className="block">
                      Het voertuig staat dan dubbel geboekt. Beide ritten worden rood in de
                      planning tot je er een verschuift.
                    </span>
                  </span>
                </label>
              </Notice>
            ) : null}
          </>
        )}
      </SaveForm>

      <SaveForm
        action={rejectTransportAction}
        submitLabel={multiple ? `Alle ${legs.length} ritten afwijzen` : 'Afwijzen'}
        savingLabel="Afwijzen..."
        savedMessage={multiple ? 'Alle ritten van deze aanvraag afgewezen.' : 'Rit afgewezen.'}
        errorMessages={REJECT_ERRORS}
        // Omlijnd en niet vol rood (V3): afwijzen is routine; vol rood is voor
        // verwijderen, de ene onomkeerbare actie, onderaan het paneel.
        submitVariant="dangerOutline"
        className="grid min-w-0 flex-[1_1_240px] content-start gap-4"
      >
        {(state) => (
          <>
            <input type="hidden" name="bookingId" value={bookingId} />
            <p className="kit-card-title">Afwijzen</p>
            <RejectReasonField state={state} message={REJECT_ERRORS.NOTE_REQUIRED} />
          </>
        )}
      </SaveForm>
    </div>
  );
}
