'use client';

import { useId, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import { useToast } from '@vtk/ui/toast';
import { OWNER_COPY, type Owner } from '@/lib/owner';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import {
  addReservationNoteAction,
  editReservationNoteAction,
  removeReservationNoteAction,
} from '@/app/actions/opmerkingen';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { AddButton, Count, Field, FieldSet, fieldClass, FormActions, IconButton, Quiet, Tag } from '@/components/kit';
import { LinkedText } from '@/components/linked-text';
import { LogisticsIcon } from '@/components/logistics-icon';
import { Avatar } from '@/components/person-avatar';
import {
  MAX_RESERVATION_NOTE,
  RESERVATION_NOTE_VISIBILITIES,
  type NoteItemOption,
  type ReservationNoteView,
  type ReservationNoteVisibility,
} from '@/lib/reservation-notes';

/**
 * Opmerkingen bij een aanvraag (M18): "box 3 was kapot", "de sleutel ligt bij
 * Jan". Naast `memberNote` en `adminNote`, die één keer op de aanvraag staan en
 * meegaan in de mails: dit is een draad, met per opmerking een auteur, een
 * tijdstip en eventueel het item waarover ze gaat.
 *
 * Het team kiest per opmerking of de aanvrager ze ook leest, met twee keuzes in
 * beeld en niet in een keuzelijst: wie het leest, zet je niet achter een
 * dichtgeklapt menu. De aanvrager kiest niets; wat hij schrijft, leest het team
 * en leest hij zelf terug.
 */

const HINTS: Record<ReservationNoteVisibility, string> = {
  TEAM: 'Voor het team: schade, wat er mis liep, wat je de volgende keer moet weten.',
  AANVRAGER: 'De aanvrager (en bij een post de leden ervan) ziet ze bij Mijn aanvragen.',
};

export function ReservationNotes({
  reservationId,
  notes,
  items,
  team,
  owner = 'LOGISTIEK',
  canWrite = true,
  locale = 'nl',
  as: Heading = 'h3',
}: {
  reservationId: string;
  /** Al gefilterd op wat deze persoon mag lezen; zie `reservationNotesFor`. */
  notes: ReservationNoteView[];
  /** De items van de aanvraag, om een opmerking aan één ervan te hangen. */
  items: NoteItemOption[];
  /** Het team kiest een zichtbaarheid; de aanvrager niet. */
  team: boolean;
  /** Van wie de aanvraag is: dat team leest de opmerkingen. */
  owner?: Owner;
  canWrite?: boolean;
  locale?: 'nl' | 'en';
  /** `h2` wanneer het blok rechtstreeks onder de paginatitel staat. */
  as?: 'h2' | 'h3';
}) {
  const en = locale === 'en';
  const teamName = OWNER_COPY[owner].name;
  /** "Logistiek" of "het Theokot", midden in een zin. */
  const teamInText = owner === 'THEOKOT' ? 'het Theokot' : teamName.nl;
  const router = useRouter();
  const showToast = useToast();
  const formId = useId();
  const [pending, startTransition] = useTransition();
  /** `null` is dicht, `'nieuw'` is een nieuwe, anders het id dat je bewerkt. */
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ text: string; itemId: string; visibility: ReservationNoteVisibility }>({
    text: '',
    itemId: '',
    visibility: 'TEAM',
  });

  function open(note: ReservationNoteView | null) {
    setEditing(note ? note.id : 'nieuw');
    setDraft(
      note
        ? {
            text: note.text,
            itemId: items.find((item) => item.itemName === note.itemName)?.itemId ?? '',
            visibility: note.visibility,
          }
        : { text: '', itemId: '', visibility: 'TEAM' }
    );
  }

  function save() {
    const input = { text: draft.text, itemId: draft.itemId, visibility: team ? draft.visibility : 'AANVRAGER' };
    startTransition(async () => {
      const result = await unsentGuard.run(() =>
        editing === 'nieuw'
          ? addReservationNoteAction(reservationId, input)
          : editReservationNoteAction(editing as string, input)
      );
      if (result === UNSENT) return;
      if (result.ok) {
        showToast({ message: result.message ?? (en ? 'Saved.' : 'Opgeslagen.'), variant: 'success' });
        setEditing(null);
        router.refresh();
      } else {
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  }

  const form = (
    <div className="grid gap-3">
      <Field label={en ? 'Comment' : 'Opmerking'}>
        <textarea
          rows={3}
          value={draft.text}
          onChange={(event) => setDraft((current) => ({ ...current, text: event.target.value }))}
          maxLength={MAX_RESERVATION_NOTE}
          placeholder={
            en ? 'e.g. one crate came back broken' : 'bv. box 3 kwam kapot terug, de klink zit los'
          }
          className={fieldClass}
          autoFocus
        />
      </Field>

      {items.length > 0 ? (
        <Field label={en ? 'About' : 'Gaat over'}>
          <select
            value={draft.itemId}
            onChange={(event) => setDraft((current) => ({ ...current, itemId: event.target.value }))}
            className={fieldClass}
          >
            <option value="">{en ? 'The whole request' : 'De hele aanvraag'}</option>
            {items.map((item) => (
              <option key={item.itemId} value={item.itemId}>
                {item.itemName}
              </option>
            ))}
          </select>
        </Field>
      ) : null}

      {team ? (
        <FieldSet legend="Wie mag dit lezen?">
          <div className="grid gap-2">
            {RESERVATION_NOTE_VISIBILITIES.map((value) => (
              <label key={value} className="flex items-start gap-2.5 text-sm text-vtk-ink">
                <input
                  type="radio"
                  name={`zichtbaarheid-${formId}`}
                  checked={draft.visibility === value}
                  onChange={() => setDraft((current) => ({ ...current, visibility: value }))}
                  className="mt-1 shrink-0"
                />
                <span className="min-w-0">
                  <span className="block font-medium">{value === 'TEAM' ? `Enkel ${teamInText}` : 'Ook de aanvrager'}</span>
                  <span className="block text-[12.5px] text-vtk-muted">{HINTS[value]}</span>
                </span>
              </label>
            ))}
          </div>
        </FieldSet>
      ) : (
        <Quiet>
          {en
            ? `${teamName.en} reads this, and you can read it back here.`
            : `${owner === 'THEOKOT' ? 'Het Theokot' : teamName.nl} leest dit, en je leest het hier zelf terug.`}
        </Quiet>
      )}

      <FormActions>
        <Button type="button" size="sm" onClick={save} disabled={pending || !draft.text.trim()}>
          {pending ? (en ? 'Saving...' : 'Opslaan...') : en ? 'Save' : 'Opslaan'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
          {en ? 'Cancel' : 'Annuleren'}
        </Button>
      </FormActions>
    </div>
  );

  return (
    <section aria-labelledby={`${formId}-titel`} className="grid gap-3">
      <Heading id={`${formId}-titel`} className="kit-card-title">
        {en ? 'Comments' : 'Opmerkingen'}
        {notes.length > 0 ? <Count>{notes.length}</Count> : null}
      </Heading>

      {notes.length === 0 && editing === null ? (
        <Quiet>
          {team
            ? 'Nog niets. Iets kapot of iets om te onthouden? Zet het hier, bij de aanvraag.'
            : en
              ? 'Nothing yet.'
              : 'Nog niets.'}
        </Quiet>
      ) : null}

      {notes.length > 0 ? (
        <ul className="kit-thread">
          {notes.map((note) => {
            if (editing === note.id) return <li key={note.id}>{form}</li>;
            const author = note.authorName ?? (en ? 'Former member' : 'Oud-lid');
            return (
              <li key={note.id} className="kit-bubble">
                {note.mine ? <Avatar me en={en} size="small" /> : <Avatar name={author} size="small" />}
                <div className="kit-bubble-text">
                  <div className="flex items-start justify-between gap-2 whitespace-normal">
                    <span className="kit-bubble-meta">
                      <span className="text-vtk-ink">{note.mine ? (en ? 'You' : 'Jij') : author}</span>
                      <span className="font-normal tabular-nums">
                        {note.createdAt}
                        {note.edited ? (en ? ', edited' : ', aangepast') : ''}
                      </span>
                      {team ? (
                        <Tag icon={note.visibility === 'TEAM' ? 'hide' : 'show'}>
                          {note.visibility === 'TEAM' ? `enkel ${teamInText}` : 'ook de aanvrager'}
                        </Tag>
                      ) : null}
                      {note.itemName ? <Tag srPrefix={en ? 'about ' : 'over '}>{note.itemName}</Tag> : null}
                    </span>
                    {canWrite && (note.mine || note.removable) ? (
                      <span className="-mr-1 flex shrink-0 items-center gap-1">
                        {note.mine ? (
                          <IconButton
                            icon="edit"
                            size="small"
                            label={en ? 'Edit' : 'Bewerken'}
                            srLabel={en ? `Edit comment from ${note.createdAt}` : `Opmerking van ${note.createdAt} bewerken`}
                            onClick={() => open(note)}
                          />
                        ) : null}
                        {note.removable ? (
                          <ConfirmActionButton
                            label={en ? 'Remove' : 'Weghalen'}
                            srLabel={en ? `Remove comment from ${note.createdAt}` : `Opmerking van ${note.createdAt} weghalen`}
                            confirmLabel={en ? 'Remove' : 'Weghalen'}
                            cancelLabel={en ? 'Cancel' : 'Annuleren'}
                            icon={<LogisticsIcon name="trash" className="h-3.5 w-3.5" />}
                            action={removeReservationNoteAction.bind(null, note.id)}
                            successMessage={en ? 'Comment removed.' : 'Opmerking weggehaald.'}
                            destructive
                            dialogTitle={en ? 'Remove comment?' : 'Opmerking weghalen?'}
                            dialogDescription={
                              en
                                ? 'This comment disappears for everyone who could read it. The request itself and its other comments stay as they are.'
                                : `Deze opmerking${note.mine ? '' : ` van ${note.authorName ?? 'een oud-lid'}`} verdwijnt voor iedereen die ze kon lezen. De aanvraag zelf en de andere opmerkingen blijven zoals ze zijn.`
                            }
                          />
                        ) : null}
                      </span>
                    ) : null}
                  </div>
                  <LinkedText text={note.text} locale={locale} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {editing === 'nieuw' ? form : null}

      {canWrite && editing === null ? (
        <AddButton onClick={() => open(null)}>{en ? 'Add comment' : 'Opmerking toevoegen'}</AddButton>
      ) : null}
    </section>
  );
}
