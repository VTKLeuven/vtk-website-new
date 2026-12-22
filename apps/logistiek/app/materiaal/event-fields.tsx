'use client';

import type { ReactNode } from 'react';
import { CheckRow, Choice, Choices, Field, fieldClass, FieldGrid, FieldSet, Section } from '@/components/kit';
import {
  emptyEventValues,
  isWerkgroep,
  splitRequesterOptions,
  type EventReservationValues,
  type RequesterOption,
} from './event-values';
import { fieldClass as markMissing, invalidAttrs, type MissingField } from '@/lib/required-fields';

export { emptyEventValues };
export type { EventReservationValues, RequesterOption };

/**
 * De groepen van het lid als keuzelijst. Posten en werkgroepen staan onder een
 * eigen kopje zodra het lid van beide iets heeft: een werkgroep is geen post, en
 * ze samen onder "post" zetten laat de keuzelijst iets anders beweren dan wat de
 * server ervan maakt (`deriveMemberRequester` leidt WERKGROEP wél correct af).
 * Heeft het lid maar één soort, dan is een kopje enkel ruis.
 */
function RequesterOptions({ groups, en }: { groups: RequesterOption[]; en: boolean }) {
  const { posten, werkgroepen } = splitRequesterOptions(groups);
  const options = (list: RequesterOption[]) =>
    list.map((group) => (
      <option key={group.id} value={group.id}>
        {group.name}
      </option>
    ));

  if (posten.length === 0 || werkgroepen.length === 0) return <>{options(groups)}</>;

  return (
    <>
      <optgroup label={en ? 'Posts' : 'Posten'}>{options(posten)}</optgroup>
      <optgroup label={en ? 'Work groups and year committees' : 'Werkgroepen en jaarwerkingen'}>
        {options(werkgroepen)}
      </optgroup>
    </>
  );
}

/**
 * Waarvoor de aanvraag is: het eerste blok van het materiaal- en het
 * flesserkeformulier, voor het aanmaken en het bewerken.
 */
export function EventRequesterFields({
  value,
  onChange,
  groups,
  locale,
  mode = 'member',
  eventPicker = null,
  linkedEventName = null,
  missing = null,
  errorId = '',
  showCollectGo = true,
}: {
  value: EventReservationValues;
  onChange: (next: EventReservationValues) => void;
  groups: RequesterOption[];
  locale: 'nl' | 'en';
  /** 'member' leidt het aanvragertype automatisch af; 'team' laat het manueel kiezen. */
  mode?: 'member' | 'team';
  /** De `EventPicker`, onder het naamveld; enkel bij een nieuwe aanvraag. */
  eventPicker?: ReactNode;
  /**
   * Naam van het evenement waaraan deze aanvraag gekoppeld is. Dan is de naam
   * geen vraag meer maar een gegeven: ze staat in de rij van de kiezer, en het
   * naamveld valt weg tot je loskoppelt.
   */
  linkedEventName?: string | null;
  /** Het veld dat bij indienen ontbrak (R7), zodat de naam het aanwijst (U5). */
  missing?: MissingField | null;
  /** Id van de foutmelding van het formulier, voor `aria-describedby`. */
  errorId?: string;
  /** Het Collect&Go-ordernummer (M10); de depotaanvraag (D14) vraagt het niet. */
  showCollectGo?: boolean;
}) {
  const en = locale === 'en';
  const optional = en ? 'optional' : 'optioneel';
  const set = <K extends keyof EventReservationValues>(key: K, v: EventReservationValues[K]) =>
    onChange({ ...value, [key]: v });

  return (
    <Section
      title={en ? 'What is it for?' : 'Waarvoor is het?'}
      note={
        mode === 'team'
          ? null
          : en
            ? 'Logistics handles requests per event and gives VTK events priority.'
            : 'Logistiek behandelt aanvragen per evenement en geeft VTK-evenementen voorrang.'
      }
    >
      <FieldGrid>
        {mode === 'team' ? (
          <FieldSet span="full" legend={en ? 'Requesting as' : 'Aanvrager'}>
            <Choices>
              {(
                [
                  ['INTERN', 'people', en ? 'A post' : 'Een post'],
                  ['WERKGROEP', 'people', en ? 'A work group' : 'Een werkgroep'],
                  ['EXTERN', 'person', en ? 'External' : 'Extern'],
                ] as const
              ).map(([type, icon, label]) => (
                <Choice
                  key={type}
                  icon={icon}
                  title={label}
                  name="requesterType"
                  value={type}
                  checked={value.requesterType === type}
                  onChange={() => set('requesterType', type)}
                />
              ))}
            </Choices>
          </FieldSet>
        ) : null}

        {/* Team-modus: volledige post/naam-keuze. Member-modus: enkel een
            post-keuze wanneer het lid meerdere posten heeft (anders automatisch). */}
        {mode === 'team' && value.requesterType === 'INTERN' ? (
          <Field label="Post" span="full">
            {/* Enkel echte posten: een werkgroep hoort onder het WERKGROEP-type,
                niet als post op een interne aanvraag. */}
            <select value={value.groupId} onChange={(e) => set('groupId', e.target.value)} className={fieldClass}>
              {splitRequesterOptions(groups).posten.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        {mode === 'team' && value.requesterType !== 'INTERN' ? (
          <Field
            span="full"
            label={
              value.requesterType === 'WERKGROEP'
                ? en
                  ? 'Work group or year committee'
                  : 'Werkgroep of jaarwerking'
                : en
                  ? 'Requester name'
                  : 'Naam aanvrager'
            }
          >
            <input
              type="text"
              value={value.requesterName}
              onChange={(e) => set('requesterName', e.target.value)}
              className={fieldClass}
            />
          </Field>
        ) : null}

        {linkedEventName ? null : (
          <Field
            label={en ? 'Event / activity' : 'Evenement / activiteit'}
            span="full"
            error={missing?.name === 'eventName' ? <span aria-hidden>{missing.message}</span> : null}
          >
            <input
              type="text"
              value={value.eventName}
              onChange={(e) => set('eventName', e.target.value)}
              placeholder={en ? 'E.g. 24-hour run' : 'Bv. 24 urenloop'}
              data-field="eventName"
              aria-required="true"
              {...invalidAttrs('eventName', missing, errorId)}
              className={markMissing(fieldClass, 'eventName', missing)}
            />
          </Field>
        )}
        {eventPicker}

        {mode === 'member' && groups.length > 1 ? (
          <Field label={en ? 'On behalf of' : 'Namens'}>
            <select
              value={value.groupId}
              onChange={(e) => {
                const chosen = groups.find((group) => group.id === e.target.value);
                onChange({
                  ...value,
                  groupId: e.target.value,
                  // Volg het type van de gekozen groep, zoals de server dat ook doet.
                  requesterType: chosen && isWerkgroep(chosen) ? 'WERKGROEP' : 'INTERN',
                });
              }}
              className={fieldClass}
            >
              <RequesterOptions groups={groups} en={en} />
            </select>
          </Field>
        ) : null}
        <Field label={en ? 'Location' : 'Locatie'} optional={optional}>
          <input
            type="text"
            value={value.eventLocation}
            onChange={(e) => set('eventLocation', e.target.value)}
            className={fieldClass}
          />
        </Field>
        <Field label={en ? 'Event start' : 'Startuur evenement'} optional={optional}>
          <input
            type="datetime-local"
            value={value.eventStart}
            onChange={(e) => set('eventStart', e.target.value)}
            className={fieldClass}
          />
        </Field>
        <Field label={en ? 'Expected attendance' : 'Verwachte opkomst'} optional={optional}>
          <input
            type="number"
            min={0}
            value={value.expectedAttendance}
            onChange={(e) => set('expectedAttendance', e.target.value)}
            className={fieldClass}
          />
        </Field>
        <Field label={en ? 'Contact person' : 'Contactpersoon'} optional={optional}>
          <input
            type="text"
            value={value.contactName}
            onChange={(e) => set('contactName', e.target.value)}
            className={fieldClass}
          />
        </Field>
        <Field label={en ? 'Contact phone' : 'Telefoon contactpersoon'} optional={optional}>
          <input
            type="tel"
            value={value.contactPhone}
            onChange={(e) => set('contactPhone', e.target.value)}
            className={fieldClass}
          />
        </Field>
        {/* Meelezend adres. Een aanvraag hoort bij een post of werkgroep, maar de
            mails komen bij één persoon toe; wie volgend jaar die post overneemt,
            vindt niets terug. Een mailbox van de werkgroep in kopie lost dat op. */}
        <Field
          label={en ? 'Email in copy' : 'E-mail in kopie'}
          optional={optional}
          hint={
            en
              ? 'Gets every mail about this request. Separate addresses with a comma.'
              : 'Krijgt elke mail over deze aanvraag. Splits adressen met een komma.'
          }
        >
          {/* `multiple`: meerdere adressen mogen, gescheiden door een komma
              (T13). Zonder dat attribuut weigert de browser de tweede al voor
              de server ze ziet. */}
          <input
            type="email"
            multiple
            value={value.notifyEmail}
            onChange={(e) => set('notifyEmail', e.target.value)}
            placeholder="logistiek.existenz@vtk.be, sarah@vtk.be"
            className={fieldClass}
          />
        </Field>
        {/* M10: wie voor de activiteit boodschappen bestelt bij Collect&Go, geeft
            het ordernummer mee; zodra de bestelmail binnen is, staan de
            producten bij deze aanvraag. Enkel voor het lid: een teambewerking
            laat het nummer staan. */}
        {mode === 'member' && showCollectGo ? (
          <Field
            label={en ? 'Collect&Go order number' : 'Collect&Go-ordernummer'}
            optional={optional}
            hint={
              en
                ? 'From the confirmation mail. Your groceries then appear with this request.'
                : 'Uit de bevestigingsmail. Je boodschappen komen dan bij deze aanvraag.'
            }
          >
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={value.collectGoOrderNumber ?? ''}
              onChange={(e) => set('collectGoOrderNumber', e.target.value)}
              placeholder={en ? 'E.g. 40288042' : 'Bv. 40288042'}
              data-field="collectGoOrderNumber"
              className={fieldClass}
            />
          </Field>
        ) : null}
      </FieldGrid>
    </Section>
  );
}

/** Zelf ophalen of laten leveren. Hoort bij de datums, niet bij het evenement. */
export function DeliveryFields({
  value,
  onChange,
  locale,
}: {
  value: EventReservationValues;
  onChange: (next: EventReservationValues) => void;
  locale: 'nl' | 'en';
}) {
  const en = locale === 'en';
  return (
    <div className="grid gap-3">
      <CheckRow
        checked={value.delivery}
        onChange={(e) => onChange({ ...value, delivery: e.target.checked })}
        label={en ? 'Delivery needed' : 'Levering nodig'}
      />
      {value.delivery ? (
        <Field label={en ? 'Delivery details' : 'Leveringsdetails'}>
          <input
            type="text"
            value={value.deliveryNote}
            onChange={(e) => onChange({ ...value, deliveryNote: e.target.value })}
            placeholder={en ? 'E.g. address, time window' : 'Bv. adres, tijdvenster'}
            className={fieldClass}
          />
        </Field>
      ) : null}
    </div>
  );
}
