'use client';

import { useState, useTransition } from 'react';
import { Button } from '@vtk/ui';
import { addTripHelperAction, removeTripHelperAction } from '@/app/actions/uitleen';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { LogisticsIcon } from '@/components/logistics-icon';
import { Avatar } from '@/components/person-avatar';
import { PhoneLink } from '@/components/phone-link';
import { useToast } from '@vtk/ui/toast';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import type { TripPickMembers, TripPostMembers } from '@/lib/trip-post-members';

export type { TripPickMembers };

/**
 * De bijrijders van een rit (V2): wie er meerijdt en op welk nummer.
 *
 * Ook ná het aanvragen te wijzigen, en niet alleen door de aanvrager: iemand van
 * Sport vraagt de rit aan, en wie er effectief meerijdt is pas de dag voordien
 * bekend, vaak bij iemand anders van dezelfde post. Dat is precies waarom dit
 * bestaat.
 *
 * Het nummer mag leeg blijven: soms weet je wel wie meegaat en nog niet zijn
 * gsm. Half ingevuld is beter dan niets ingevuld, want de chauffeur weet dan
 * tenminste op wie hij staat te wachten.
 */

export type TripHelper = {
  id: string;
  name: string;
  phone: string | null;
  /** Het lid, wanneer het uit de post gekozen werd (M25); anders leeg. */
  userId?: string | null;
  /**
   * Mag deze bijrijder weg? Standaard volgt dat `canEdit`. Een praesidiumlid mag
   * bij elke rit toevoegen maar enkel de eigen toevoegingen weghalen (F6.24),
   * dus daar staat het per bijrijder.
   */
  removable?: boolean;
};

/** Zoveel leden staan er zonder "Meer"; een post telt er gauw vijftien. */
const VISIBLE_POST_MEMBERS = 3;

export function TripHelpers({
  bookingId,
  helpers,
  legacyNote,
  canEdit,
  locale = 'nl',
  variant = 'list',
  postMembers = null,
  pickMembers = null,
}: {
  bookingId: string;
  helpers: TripHelper[];
  /** De vrije tekst van vóór V2, indien die er nog staat. */
  legacyNote?: string | null;
  canEdit: boolean;
  locale?: 'nl' | 'en';
  /**
   * `people`: als rij mensen met een rondje en een belknop, onder de
   * contactpersoon op "Mijn ritten" (`app/ritten/ritten.css`). Zonder eigen kop:
   * daar staat het blok al onder "Mensen".
   */
  variant?: 'list' | 'people';
  postMembers?: TripPostMembers | null;
  /**
   * De leden van de aanvragende post om als bijrijder te kiezen (M25), met
   * enkel hun naam. Enkel meegeven aan wie bij die post hoort (of het team): de
   * lijst noemt wie er in een post zit. Zonder dit valt het formulier terug op
   * `postMembers` waar die er staan, en anders op de twee tekstvelden.
   */
  pickMembers?: TripPickMembers | null;
}) {
  const en = locale === 'en';
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ name: '', phone: '' });
  // "Iemand anders": de twee tekstvelden in plaats van de leden van de post.
  const [typing, setTyping] = useState(false);
  // Met de rit erbij: in de planning blijft dit blok staan wanneer je een andere
  // rit aanklikt, en die hoort weer met drie te beginnen.
  const [expandedFor, setExpandedFor] = useState<string | null>(null);

  // Enkel zolang er niemand staat, ook geen oude vrije tekst: die zegt al wie er
  // meegaat, en dan is een lijst van de hele post ruis.
  const members =
    helpers.length === 0 && !legacyNote && postMembers && postMembers.members.length > 0 ? postMembers : null;
  const expanded = expandedFor === bookingId;
  const shownMembers = members ? (expanded ? members.members : members.members.slice(0, VISIBLE_POST_MEMBERS)) : [];
  const hiddenMembers = members ? members.members.length - VISIBLE_POST_MEMBERS : 0;
  const membersIntro = members
    ? en
      ? `No passenger yet. Members of ${members.groupName}:`
      : `Nog geen bijrijder. Leden van ${members.groupName}:`
    : null;
  const membersId = `trip-post-members-${bookingId}`;

  function moreButton(className: string) {
    if (hiddenMembers <= 0) return null;
    return (
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={membersId}
        onClick={() => setExpandedFor(expanded ? null : bookingId)}
        className={className}
      >
        {expanded ? (en ? 'Less' : 'Minder') : `${en ? 'More' : 'Meer'} (${hiddenMembers})`}
      </button>
    );
  }

  // Wie je met één klik kan toevoegen (M25): de leden van de post, zonder wie
  // al meerijdt. Op naam én op lid, want een bijrijder van vóór M25 heeft geen
  // lid maar wel dezelfde naam.
  const taken = new Set(helpers.flatMap((helper) => [helper.userId ?? '', helper.name.trim().toLowerCase()]));
  const pickSource: TripPickMembers | null =
    pickMembers ?? (postMembers ? { groupName: postMembers.groupName, members: postMembers.members } : null);
  const pickable = pickSource
    ? pickSource.members.filter((member) => !taken.has(member.id) && !taken.has(member.name.trim().toLowerCase()))
    : [];
  const [pickingId, setPickingId] = useState<string | null>(null);

  function add(input: { name?: string; phone?: string; memberId?: string } = draft) {
    startTransition(async () => {
      const result = await unsentGuard.run(() => addTripHelperAction(bookingId, input));
      setPickingId(null);
      if (result === UNSENT) return;
      if (result.ok) {
        showToast({ message: result.message ?? 'Toegevoegd.', variant: 'success' });
        setDraft({ name: '', phone: '' });
        setOpen(false);
        setTyping(false);
      } else {
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  }

  function pick(member: { id: string; name: string }) {
    setPickingId(member.id);
    add({ memberId: member.id });
  }

  /** "Rijdt mee" naast een lid in de lijst "Leden van X" (M25). */
  function ridesAlongButton(member: { id: string; name: string }, className: string) {
    if (!canEdit || taken.has(member.id)) return null;
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => pick(member)}
        aria-label={`${member.name} ${en ? 'rides along' : 'rijdt mee'}`}
        className={className}
      >
        {pickingId === member.id ? (en ? 'Adding...' : 'Toevoegen...') : en ? 'Rides along' : 'Rijdt mee'}
      </button>
    );
  }

  const inputClass = 'h-9 w-full rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink';

  const showPicker = pickable.length > 0 && !typing;
  const form = (
    <div className="grid gap-2 rounded-[12px] border border-dashed border-vtk-navy/25 p-3">
      {showPicker ? (
        <>
          {/* Eerst de leden van de post (M25): wie meerijdt, is bijna altijd
              iemand van de post die de rit aanvroeg. Eén klik voegt toe; het
              nummer vult de server zelf in. */}
          <p className="text-xs font-medium text-vtk-muted">
            {en
              ? `Who rides along? Members of ${pickSource?.groupName}`
              : `Wie rijdt mee? Leden van ${pickSource?.groupName}`}
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {pickable.map((member) => (
              <li key={member.id}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => pick(member)}
                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-vtk-navy/15 bg-vtk-surface px-3 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/40 disabled:opacity-60"
                >
                  <span aria-hidden>+</span>
                  {pickingId === member.id ? (en ? 'Adding...' : 'Toevoegen...') : member.name}
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button
              type="button"
              onClick={() => setTyping(true)}
              className="text-sm font-medium text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
            >
              {en ? 'Someone else' : 'Iemand anders'}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-sm font-medium text-vtk-muted underline underline-offset-4"
            >
              {en ? 'Cancel' : 'Annuleren'}
            </button>
          </div>
        </>
      ) : (
        <>
          <label className="grid gap-1 text-xs font-medium text-vtk-muted">
            {en ? 'Name' : 'Naam'}
            <input
              type="text"
              value={draft.name}
              onChange={(event) => setDraft((c) => ({ ...c, name: event.target.value }))}
              className={inputClass}
            />
          </label>
          <label className="grid gap-1 text-xs font-medium text-vtk-muted">
            {en ? 'Phone (optional)' : 'Telefoon (optioneel)'}
            <input
              type="tel"
              value={draft.phone}
              onChange={(event) => setDraft((c) => ({ ...c, phone: event.target.value }))}
              placeholder="+32 4.."
              className={inputClass}
            />
          </label>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={() => add(draft)} disabled={pending || !draft.name.trim()}>
              {pending ? (en ? 'Adding...' : 'Toevoegen...') : en ? 'Add' : 'Toevoegen'}
            </Button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setTyping(false);
              }}
              className="text-sm font-medium text-vtk-muted underline underline-offset-4"
            >
              {en ? 'Cancel' : 'Annuleren'}
            </button>
          </div>
        </>
      )}
    </div>
  );

  function removeButton(helper: TripHelper) {
    return (
      <ConfirmActionButton
        label={`${en ? 'Remove' : 'Weghalen'}: ${helper.name}`}
        confirmLabel={en ? 'Remove' : 'Weghalen'}
        icon={<LogisticsIcon name="close" className="h-3.5 w-3.5" />}
        action={removeTripHelperAction.bind(null, helper.id)}
        successMessage={en ? 'Removed.' : 'Bijrijder weggehaald.'}
        destructive
        dialogTitle={en ? 'Remove passenger?' : 'Bijrijder weghalen?'}
        dialogDescription={
          en
            ? `${helper.name} disappears from the trip; the driver will not see the name or number any more. The trip itself does not change.`
            : `${helper.name} verdwijnt van de rit; de chauffeur ziet de naam en het nummer dan niet meer. Aan de rit zelf verandert er niets.`
        }
      />
    );
  }

  if (variant === 'people') {
    return (
      <>
        {members ? (
          <>
            <p className="trips-quiet">{membersIntro}</p>
            <ul className="trips-people" id={membersId}>
              {shownMembers.map((member) => {
                const call = member.phone ? `${en ? 'Call' : 'Bel'} ${member.name.split(' ')[0]}: ${member.phone}` : '';
                const role = en ? `Member of ${members.groupName}` : `Lid van ${members.groupName}`;
                return (
                  <li key={member.id} className="trips-person">
                    <Avatar name={member.name} />
                    <span className="trips-person-text">
                      <span className="trips-person-name">{member.name}</span>
                      <span className="trips-person-role">
                        {member.phone ? role : `${role}, ${en ? 'no number' : 'geen nummer'}`}
                      </span>
                    </span>
                    <span className="trips-person-actions">
                      {ridesAlongButton(member, 'trips-add')}
                      {member.phone ? (
                        <a
                          href={`tel:${member.phone.replace(/[^\d+]/g, '')}`}
                          className="trips-round"
                          title={call}
                          aria-label={call}
                        >
                          <LogisticsIcon name="phone" className="h-4 w-4" strokeWidth={2} />
                        </a>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
            {moreButton('trips-add')}
          </>
        ) : null}
        {helpers.length > 0 || legacyNote ? (
          <ul className="trips-people">
            {helpers.map((helper) => {
              const call = helper.phone ? `${en ? 'Call' : 'Bel'} ${helper.name.split(' ')[0]}: ${helper.phone}` : '';
              return (
                <li key={helper.id} className="trips-person">
                  <Avatar name={helper.name} />
                  <span className="trips-person-text">
                    <span className="trips-person-name">{helper.name}</span>
                    <span className="trips-person-role">
                      {helper.phone
                        ? en
                          ? 'Passenger'
                          : 'Bijrijder'
                        : en
                          ? 'Passenger, no number'
                          : 'Bijrijder, geen nummer'}
                    </span>
                  </span>
                  <span className="trips-person-actions">
                    {helper.phone ? (
                      <a
                        href={`tel:${helper.phone.replace(/[^\d+]/g, '')}`}
                        className="trips-round"
                        title={call}
                        aria-label={call}
                      >
                        <LogisticsIcon name="phone" className="h-4 w-4" strokeWidth={2} />
                      </a>
                    ) : null}
                    {(helper.removable ?? canEdit) ? removeButton(helper) : null}
                  </span>
                </li>
              );
            })}
            {legacyNote ? <li className="trips-quiet italic">{legacyNote}</li> : null}
          </ul>
        ) : null}
        {canEdit ? (
          open ? (
            form
          ) : (
            <button type="button" onClick={() => setOpen(true)} className="trips-add">
              {en ? '+ Passenger' : '+ Bijrijder'}
            </button>
          )
        ) : null}
      </>
    );
  }

  return (
    <div className="grid gap-2">
      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-vtk-muted">
        {en ? 'Passengers' : 'Bijrijders'}
      </p>

      {members ? (
        <>
          <p className="text-sm text-vtk-muted">{membersIntro}</p>
          <ul className="grid gap-1.5" id={membersId}>
            {shownMembers.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium text-vtk-ink">{member.name}</span>
                {member.phone ? (
                  <PhoneLink number={member.phone} />
                ) : (
                  <span className="text-xs text-vtk-muted">{en ? 'no number' : 'geen nummer'}</span>
                )}
                {ridesAlongButton(
                  member,
                  'ml-auto min-h-7 rounded-full border border-vtk-navy/15 px-2.5 text-xs font-semibold text-vtk-ink transition hover:border-vtk-navy/40 disabled:opacity-60'
                )}
              </li>
            ))}
          </ul>
          {moreButton(
            'justify-self-start text-sm font-medium text-vtk-navy underline decoration-vtk-yellow underline-offset-4'
          )}
        </>
      ) : helpers.length === 0 && !legacyNote ? (
        <p className="text-sm text-vtk-muted">
          {en ? 'Nobody yet.' : 'Nog niemand.'}
          {canEdit ? (en ? ' You can add them later too.' : ' Je kan ze ook later nog toevoegen.') : ''}
        </p>
      ) : (
        <ul className="grid gap-1.5">
          {helpers.map((helper) => (
            <li key={helper.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium text-vtk-ink">{helper.name}</span>
              {helper.phone ? (
                <PhoneLink number={helper.phone} />
              ) : (
                <span className="text-xs text-vtk-muted">{en ? 'no number' : 'geen nummer'}</span>
              )}
              {(helper.removable ?? canEdit) ? removeButton(helper) : null}
            </li>
          ))}
          {/* De vrije tekst van vóór V2 blijft leesbaar staan: ze kan "twee
              helpers van onze werkgroep" zeggen, en dat is informatie die de
              chauffeur onderweg gebruikt. */}
          {legacyNote ? <li className="text-sm italic text-vtk-body">{legacyNote}</li> : null}
        </ul>
      )}

      {/* Het formulier staat onder elkaar. Het stond in drie kolommen zodra het
          scherm breed was, maar het leeft in een zijbalk van 340px en in een
          kaartje van 352px: daar werden het drie stroken van honderd pixels
          waarin de knop over het telefoonveld viel. */}
      {canEdit ? (
        open ? (
          form
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="justify-self-start rounded-full border border-vtk-navy/15 px-3 py-1 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/40"
          >
            {en ? '+ Add passenger' : '+ Bijrijder toevoegen'}
          </button>
        )
      ) : null}
    </div>
  );
}
