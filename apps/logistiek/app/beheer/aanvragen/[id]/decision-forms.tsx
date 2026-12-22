'use client';

import { SaveForm } from '@/components/ui/save-form';
import { approveReservationAction, rejectReservationAction } from '@/app/actions/beheer';
import { Choice, Choices, Field, fieldClass, FieldSet, Section } from '@/components/kit';
import { RejectReasonField } from '@/components/reject-reason-field';

const APPROVE_ERRORS = {
  MODE_REQUIRED: 'Kies hoe er betaald wordt.',
  NOT_FOUND: 'Aanvraag niet gevonden.',
  NOT_REQUESTED: 'Deze aanvraag is al beslist.',
  NO_STOCK: 'Onvoldoende voorraad in deze periode; er is intussen iets anders goedgekeurd.',
  FLESSERKE_NO_STOCK:
    'Het flesserke heeft niet genoeg meer voor deze aanvraag: wat eerder aangevraagd of goedgekeurd werd, gaat voor. Verlaag het aantal of wijs af.',
  ALL_REJECTED:
    'Er blijft niets over om goed te keuren: elk item staat op "niet toegekend". Wijs de aanvraag dan af, met een reden, in plaats van ze goed te keuren.',
};

const REJECT_ERRORS = {
  NOTE_REQUIRED: 'Geef een reden mee; het lid ziet die bij de aanvraag.',
  NOT_FOUND: 'Aanvraag niet gevonden.',
  NOT_REQUESTED: 'Deze aanvraag is al beslist.',
};

/**
 * De beslissing over de aanvraag: links goedkeuren, rechts afwijzen. Eén volle
 * knop; afwijzen vraagt een reden en staat er rustiger naast.
 */
export function DecisionForms({
  reservationId,
  totalCents,
  charged,
}: {
  reservationId: string;
  totalCents: number;
  /** Betaalt deze aanvrager? Enkel externen; zie `chargesRequester`. */
  charged: boolean;
}) {
  return (
    <Section title="Beslissing">
      <div className="grid gap-x-8 gap-y-7 md:grid-cols-2">
        <SaveForm
          action={approveReservationAction}
          submitLabel="Goedkeuren"
          savingLabel="Goedkeuren..."
          savedMessage="Aanvraag goedgekeurd."
          errorMessages={APPROVE_ERRORS}
          className="grid content-start gap-4"
        >
          <input type="hidden" name="reservationId" value={reservationId} />
          {charged ? (
            <FieldSet legend="Betaalwijze">
              <Choices>
                <Choice
                  icon="link"
                  name="paymentMode"
                  value="ONLINE"
                  defaultChecked={totalCents > 0}
                  title="Online betalen"
                  note="Betaallink voor het lid"
                />
                <Choice
                  icon="euro"
                  name="paymentMode"
                  value="OFFLINE"
                  defaultChecked={totalCents === 0}
                  title="Betalen bij afhaling"
                  note="Cash of Payconiq"
                />
              </Choices>
            </FieldSet>
          ) : (
            // De action eist een betaalwijze (MODE_REQUIRED). Enkel de keuze
            // verbergen zou een interne aanvraag onbeslisbaar maken; OFFLINE is
            // hier de betekenisloze maar veilige waarde, want er volgt geen
            // betaallink en "betaald" wordt voor een interne aanvraag nergens
            // gevraagd. Laat dit veld dus staan.
            <input type="hidden" name="paymentMode" value="OFFLINE" />
          )}
          <Field label="Nota voor het lid" optional="optioneel">
            <input
              type="text"
              name="adminNote"
              placeholder="Bv. afhalen kan tussen 18u en 19u"
              className={fieldClass}
            />
          </Field>
        </SaveForm>

        <SaveForm
          action={rejectReservationAction}
          submitLabel="Afwijzen"
          savingLabel="Afwijzen..."
          savedMessage="Aanvraag afgewezen."
          errorMessages={REJECT_ERRORS}
          submitVariant="dangerOutline"
          className="grid content-start gap-4 border-t border-vtk-navy/10 pt-6 md:border-l md:border-t-0 md:pl-8 md:pt-0"
        >
          {(state) => (
            <>
              <input type="hidden" name="reservationId" value={reservationId} />
              <RejectReasonField
                state={state}
                message={REJECT_ERRORS.NOTE_REQUIRED}
                placeholder="Bv. materiaal nodig voor de 24 urenloop"
              />
            </>
          )}
        </SaveForm>
      </div>
    </Section>
  );
}
