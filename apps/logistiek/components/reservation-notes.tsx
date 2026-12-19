'use client';

import { useId, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import { useToast } from '@vtk/ui/toast';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import {
  addReservationNoteAction,
  editReservationNoteAction,
  removeReservationNoteAction,
} from '@/app/actions/opmerkingen';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { LinkedText } from '@/components/linked-text';
import { LogisticsIcon } from '@/components/logistics-icon';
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

const LABELS: Record<ReservationNoteVisibility, { nl: string; en: string }> = {
  TEAM: { nl: 'Enkel Logistiek', en: 'Logistics only' },
  AANVRAGER: { nl: 'Ook de aanvrager', en: 'Also the requester' },
};

const HINTS: Record<ReservationNoteVisibility, string> = {
  TEAM: 'Voor het team: schade, wat er mis liep, wat je de volgende keer moet weten.',
  AANVRAGER: 'De aanvrager (en bij een post de leden ervan) ziet ze bij Mijn aanvragen.',
};

export function ReservationNotes({
  reservationId,
  notes,
  items,
  team,
  canWrite = true,
  locale = 'nl',
}: {
  reservationId: string;
  /** Al gefilterd op wat deze persoon mag lezen; zie `reservationNotesFor`. */
  notes: ReservationNoteView[];
  /** De items van de aanvraag, om een opmerking aan één ervan te hangen. */
  items: NoteItemOption[];
  /** Het team kiest een zichtbaarheid; de aanvrager niet. */
  team: boolean;
  canWrite?: boolean;
  locale?: 'nl' | 'en';
}) {
  const en = locale === 'en';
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
    <div className="grid gap-3 rounded-[12px] border border-dashed border-vtk-navy/25 p-3">
      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        {en ? 'Comment' : 'Opmerking'}
        <textarea
          rows={3}
          value={draft.text}
          onChange={(event) => setDraft((current) => ({ ...current, text: event.target.value }))}
          maxLength={MAX_RESERVATION_NOTE}
          placeholder={
            en ? 'e.g. one crate came back broken' : 'bv. box 3 kwam kapot terug, de klink zit los'
          }
          className="w-full rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 py-2 text-sm text-vtk-ink placeholder:text-vtk-muted"
          autoFocus
        />
      </label>

      {items.length > 0 ? (
        <label className="grid gap-1 text-xs font-medium text-vtk-muted">
          {en ? 'About' : 'Gaat over'}
          <select
            value={draft.itemId}
            onChange={(event) => setDraft((current) => ({ ...current, itemId: event.target.value }))}
            className="h-10 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink"
          >
            <option value="">{en ? 'The whole request' : 'De hele aanvraag'}</option>
            {items.map((item) => (
              <option key={item.itemId} value={item.itemId}>
                {item.itemName}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {team ? (
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-xs font-medium text-vtk-muted">Wie mag dit lezen?</legend>
          {RESERVATION_NOTE_VISIBILITIES.map((value) => (
            <label key={value} className="flex items-start gap-2 text-sm text-vtk-ink">
              <input
                type="radio"
                name={`zichtbaarheid-${formId}`}
                checked={draft.visibility === value}
                onChange={() => setDraft((current) => ({ ...current, visibility: value }))}
                className="mt-1 shrink-0"
              />
              <span className="min-w-0">
                <span className="font-medium">{LABELS[value].nl}</span>
                <br />
                <span className="text-xs text-vtk-muted">{HINTS[value]}</span>
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="text-xs text-vtk-muted">
          {en
            ? 'Logistics reads this, and you can read it back here.'
            : 'Logistiek leest dit, en je leest het hier zelf terug.'}
        </p>
      )}

      <div className="flex items-center gap-2">
        <Button type="button" size="sm" onClick={save} disabled={pending || !draft.text.trim()}>
          {pending ? (en ? 'Saving...' : 'Opslaan...') : en ? 'Save' : 'Opslaan'}
        </Button>
        <button
          type="button"
          onClick={() => setEditing(null)}
          className="text-sm font-medium text-vtk-muted underline underline-offset-4"
        >
          {en ? 'Cancel' : 'Annuleren'}
        </button>
      </div>
    </div>
  );

  return (
    <section aria-labelledby={`${formId}-titel`} className="grid gap-2">
      <h3 id={`${formId}-titel`} className="text-sm font-semibold text-vtk-ink">
        {en ? 'Comments' : 'Opmerkingen'}
        {notes.length > 0 ? <span className="font-normal text-vtk-muted"> ({notes.length})</span> : null}
      </h3>

      {notes.length === 0 && editing === null ? (
        <p className="text-sm text-vtk-muted">
          {team
            ? 'Nog niets. Iets kapot of iets om te onthouden? Zet het hier, bij de aanvraag.'
            : en
              ? 'Nothing yet.'
              : 'Nog niets.'}
        </p>
      ) : null}

      {notes.length > 0 ? (
        <ul className="grid gap-2">
          {notes.map((note) =>
            editing === note.id ? (
              <li key={note.id}>{form}</li>
            ) : (
              <li key={note.id} className="rounded-lg bg-vtk-paper px-3 py-2 text-sm text-vtk-body">
                <div className="flex items-start gap-2">
                  <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-xs font-medium text-vtk-ink">
                      {note.mine ? (en ? 'You' : 'Jij') : (note.authorName ?? (en ? 'Former member' : 'Oud-lid'))}
                    </span>
                    <span className="text-xs tabular-nums text-vtk-muted">
                      {note.createdAt}
                      {note.edited ? (en ? ', edited' : ', aangepast') : ''}
                    </span>
                    {team ? (
                      <span className="rounded-full bg-vtk-navy/8 px-2 py-0.5 text-[10px] font-semibold text-vtk-navy">
                        {note.visibility === 'TEAM' ? 'enkel Logistiek' : 'ook de aanvrager'}
                      </span>
                    ) : null}
                    {note.itemName ? (
                      <span className="rounded-full border border-vtk-navy/15 px-2 py-0.5 text-[10px] font-semibold text-vtk-ink">
                        {en ? 'About' : 'Over'}: {note.itemName}
                      </span>
                    ) : null}
                  </p>
                  {canWrite && (note.mine || note.removable) ? (
                    <span className="flex shrink-0 items-center gap-1">
                      {note.mine ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="w-8 !px-0"
                          onClick={() => open(note)}
                          aria-label={en ? `Edit comment from ${note.createdAt}` : `Opmerking van ${note.createdAt} bewerken`}
                          title={en ? 'Edit' : 'Bewerken'}
                        >
                          <LogisticsIcon name="edit" className="h-4 w-4" />
                        </Button>
                      ) : null}
                      {note.removable ? (
                        <ConfirmActionButton
                          label={en ? `Remove comment from ${note.createdAt}` : `Opmerking van ${note.createdAt} weghalen`}
                          confirmLabel={en ? 'Remove' : 'Weghalen'}
                          cancelLabel={en ? 'Cancel' : 'Annuleren'}
                          icon={<LogisticsIcon name="trash" className="h-4 w-4" />}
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
                <p className="mt-1 whitespace-pre-wrap">
                  <LinkedText text={note.text} locale={locale} />
                </p>
              </li>
            )
          )}
        </ul>
      ) : null}

      {editing === 'nieuw' ? form : null}

      {canWrite && editing === null ? (
        <button
          type="button"
          onClick={() => open(null)}
          className="justify-self-start rounded-full border border-vtk-navy/15 px-3 py-1 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/40"
        >
          {en ? '+ Add comment' : '+ Opmerking toevoegen'}
        </button>
      ) : null}
    </section>
  );
}
