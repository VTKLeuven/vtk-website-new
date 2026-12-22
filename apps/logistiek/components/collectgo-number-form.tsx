'use client';

import { useId, useMemo, useState } from 'react';
import { setCollectGoNumberAction } from '@/app/actions/collectgo-number';
import { fieldClass, Quiet } from '@/components/kit';
import { SaveForm } from '@/components/ui/save-form';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import { COLLECTGO_NUMBER_ERRORS, collectGoNumberIntent } from '@/lib/member-collectgo';

type Props = {
  reservationId: string;
  /** Het nummer dat nu bij de aanvraag staat. */
  current: string | null;
  /** Hangt er al een bestelmail aan? Dan zegt het wissen dat de producten meegaan. */
  linked: boolean;
  locale: LogistiekLocale;
  /**
   * Waarover het gaat, voor een screenreader, wanneer er meer dan één veld op de
   * pagina staat ("materiaal van Carol, afhalen za 12 december").
   */
  context?: string;
  /**
   * De uitleg onder het veld (waar het nummer staat, dat het ook na het
   * afhalen kan). Uit wanneer de pagina ze al één keer boven meerdere velden zet.
   */
  showHint?: boolean;
};

/**
 * Het Collect&Go-ordernummer van één aanvraag doorgeven, wijzigen of wissen
 * (M29). Eén veld met een knop ernaast; de uitkomst komt als toast
 * (`SaveForm`), met wat er met de bestelmail gebeurde.
 *
 * De knop zegt wat hij doet: "Doorgeven" zonder nummer, "Wijzigen" met een, en
 * "Wissen" (met een bevestiging) wanneer het veld leeg gemaakt is. Staat er
 * hetzelfde nummer als bewaard, dan valt er niets te doen en staat de knop uit.
 */
export function CollectGoNumberForm(props: Props) {
  // Opnieuw beginnen zodra het bewaarde nummer verandert (na het opslaan en het
  // verversen), anders blijft het veld op de vorige invoer staan.
  return <NumberForm key={props.current ?? ''} {...props} />;
}

function NumberForm({ reservationId, current, linked, locale, context, showHint = true }: Props) {
  const en = locale === 'en';
  const inputId = useId();
  const hintId = useId();
  const [draft, setDraft] = useState(current ?? '');
  const intent = collectGoNumberIntent(current, draft);
  const action = useMemo(() => setCollectGoNumberAction.bind(null, reservationId), [reservationId]);

  const submitLabel =
    intent === 'clear' ? (en ? 'Clear' : 'Wissen') : current ? (en ? 'Change' : 'Wijzigen') : en ? 'Pass on' : 'Doorgeven';

  return (
    <SaveForm
      action={action}
      submitLabel={submitLabel}
      submitVariant={intent === 'clear' ? 'dangerOutline' : current ? 'ghost' : 'primary'}
      savingLabel={en ? 'Saving...' : 'Opslaan...'}
      savedMessage={en ? 'Saved.' : 'Opgeslagen.'}
      errorMessages={COLLECTGO_NUMBER_ERRORS[locale]}
      fallbackErrorMessage={en ? 'Saving did not work. Try again.' : 'Opslaan is niet gelukt. Probeer opnieuw.'}
      resetOnSuccess={false}
      submitDisabled={intent === 'unchanged'}
      confirmSubmit={
        intent === 'clear' && current
          ? {
              title: en ? `Clear Collect&Go number ${current}?` : `Collect&Go-nummer ${current} wissen?`,
              description: en ? (
                <>
                  <p>
                    Gone: number {current} on this request
                    {linked
                      ? ', and the link with its order mail: the products are no longer with this request or on its equipment list.'
                      : '.'}
                  </p>
                  <p className="mt-2">
                    Kept: {linked ? 'the order mail itself, with Logistics. Enter the number again and it links back.' : 'the request itself, unchanged.'}
                  </p>
                </>
              ) : (
                <>
                  <p>
                    Weg: het nummer {current} bij deze aanvraag
                    {linked
                      ? ', en de koppeling met de bestelmail: de producten staan niet meer bij de aanvraag en niet meer op haar materiaallijst.'
                      : '.'}
                  </p>
                  <p className="mt-2">
                    Blijft: {linked ? 'de bestelmail zelf, bij Logistiek. Tik je het nummer opnieuw in, dan koppelt ze terug.' : 'de aanvraag zelf, ongewijzigd.'}
                  </p>
                </>
              ),
              confirmLabel: en ? 'Clear' : 'Wissen',
              cancelLabel: en ? 'Cancel' : 'Annuleren',
            }
          : null
      }
      className="flex flex-wrap items-end gap-x-3 gap-y-2"
      footer={({ submitButton, confirmDialog }) => (
        <>
          {/* Even hoog als het veld ernaast. */}
          <span className="[&>button]:min-h-11">{submitButton}</span>
          {confirmDialog}
          {showHint ? (
            <p id={hintId} className="kit-field-hint basis-full">
              {en
                ? 'The number is in the Collect&Go confirmation mail. You can still pass it on or correct it after pickup.'
                : 'Het nummer staat in de bevestigingsmail van Collect&Go. Ook na het afhalen kan je het nog doorgeven of verbeteren.'}
            </p>
          ) : null}
        </>
      )}
    >
      <label htmlFor={inputId} className="grid gap-1.5">
        <span className="kit-field-label">
          {en ? 'Collect&Go order number' : 'Collect&Go-ordernummer'}
          {context ? <span className="sr-only">{`, ${context}`}</span> : null}
        </span>
        <input
          id={inputId}
          name="collectGoOrderNumber"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={draft}
          onChange={(field) => setDraft(field.target.value)}
          placeholder={en ? 'E.g. 40288042' : 'Bv. 40288042'}
          aria-describedby={showHint ? hintId : undefined}
          className={`${fieldClass} tabular-nums sm:!w-56`}
        />
      </label>
    </SaveForm>
  );
}

/**
 * Het veld op de pagina van een aanvraag die je niet meer via het formulier
 * bewerkt (afgehaald, betaald, of van een collega). Staat er al een nummer, dan
 * toont `CollectGoOrderLines` erboven de kop, het nummer en de producten; zonder
 * nummer zet dit zelf de kop.
 */
export function RequestCollectGoNumber({
  reservationId,
  current,
  linked,
  locale,
  as: Heading = 'h3',
}: Omit<Props, 'context'> & { as?: 'h2' | 'h3' }) {
  const en = locale === 'en';
  return (
    <div className="grid gap-3">
      {current ? null : (
        <>
          <Heading className="kit-card-title">Collect&amp;Go</Heading>
          <Quiet>
            {en
              ? 'Ordered groceries for this activity at Collect&Go? Pass on the order number; the products then appear with this request.'
              : 'Boodschappen besteld bij Collect&Go voor deze activiteit? Geef het ordernummer door; de producten komen dan bij deze aanvraag.'}
          </Quiet>
        </>
      )}
      <CollectGoNumberForm reservationId={reservationId} current={current} linked={linked} locale={locale} />
    </div>
  );
}
