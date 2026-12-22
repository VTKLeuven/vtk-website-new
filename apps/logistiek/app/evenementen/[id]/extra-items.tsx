'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import { InfoTip } from '@vtk/ui/info-tip';
import { useToast } from '@vtk/ui/toast';
import { addEventExtraItemAction, removeEventExtraItemAction } from '@/app/actions/uitleen';
import { Field, fieldClass, Meta, Section, Tag } from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

/**
 * Materiaal dat niet van Logistiek komt (E5): het theokot, de vicepraeses,
 * iemands eigen boxen.
 *
 * Het staat hier zodat de materiaallijst die de dag zelf meegaat compleet is.
 * Geen voorraad en geen goedkeuring: het is een notitie, geen aanvraag.
 */
export type ExtraItem = {
  id: string;
  source: string;
  itemName: string;
  quantity: number;
  note: string | null;
};

export function EventExtraItems({
  eventId,
  items,
  en,
}: {
  eventId: string;
  items: ExtraItem[];
  en: boolean;
}) {
  const router = useRouter();
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState({ source: '', itemName: '', quantity: '1', note: '' });
  const ready = Boolean(draft.itemName.trim() && draft.source.trim());

  function add() {
    startTransition(async () => {
      const result = await unsentGuard.run(() => addEventExtraItemAction({ eventId, ...draft }));
      if (result === UNSENT) return;
      if (!result.ok) {
        showToast({ message: result.error, variant: 'error', duration: 0 });
        return;
      }
      setDraft({ source: '', itemName: '', quantity: '1', note: '' });
      showToast({ message: result.message ?? (en ? 'Added.' : 'Toegevoegd.'), variant: 'success' });
      router.refresh();
    });
  }

  return (
    <Section
      title={en ? 'Material from elsewhere' : 'Materiaal van elders'}
      note={
        en
          ? 'What you do not borrow from Logistics, so the list for that day is complete.'
          : 'Wat je niet bij Logistiek leent, zodat de lijst voor die dag compleet is.'
      }
      info={
        <InfoTip label={en ? 'What this is for' : 'Waarvoor dit dient'}>
          <p>
            {en
              ? 'The theokot, the vice-president, your own gear. Purely a note: nobody approves it, and Logistics does not bring it.'
              : 'Het theokot, de vicepraeses, je eigen spullen. Puur een notitie: niemand keurt ze goed, en Logistiek brengt het niet mee.'}
          </p>
        </InfoTip>
      }
    >
      <div className="grid gap-4">
        {items.length > 0 ? (
          <ul className="divide-y divide-vtk-navy/10 border-y border-vtk-navy/10">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-2.5">
                <span className="grid min-w-0 flex-1 gap-1">
                  <span className="kit-title-line">
                    <span className="kit-title">{`${item.quantity}× ${item.itemName}`}</span>
                    <Tag srPrefix={en ? 'from ' : 'van '}>{item.source}</Tag>
                  </span>
                  {item.note ? <Meta icon="note">{item.note}</Meta> : null}
                </span>
                <ConfirmActionButton
                  label={en ? 'Remove' : 'Weghalen'}
                  srLabel={`${en ? 'Remove' : 'Weghalen'}: ${item.itemName}`}
                  confirmLabel={en ? 'Remove' : 'Weghalen'}
                  cancelLabel={en ? 'Cancel' : 'Annuleren'}
                  icon={<LogisticsIcon name="trash" className="h-3.5 w-3.5" />}
                  action={removeEventExtraItemAction.bind(null, item.id)}
                  successMessage={en ? 'Removed.' : 'Weggehaald.'}
                  destructive
                  dialogTitle={en ? `Remove ${item.itemName}?` : `${item.itemName} weghalen?`}
                  dialogDescription={
                    en
                      ? 'It disappears from this list and from the printed list of the event. Your requests to Logistics stay as they are.'
                      : 'Het verdwijnt van deze lijst en van het afdrukbare blad van het evenement. Je aanvragen bij Logistiek blijven zoals ze zijn.'
                  }
                />
              </li>
            ))}
          </ul>
        ) : null}

        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) add();
          }}
        >
          <div className="min-w-0 flex-[2_1_150px]">
            <Field label={en ? 'What' : 'Wat'}>
              <input
                type="text"
                value={draft.itemName}
                onChange={(field) => setDraft({ ...draft, itemName: field.target.value })}
                placeholder={en ? 'E.g. beamer' : 'Bv. beamer'}
                className={fieldClass}
              />
            </Field>
          </div>
          <div className="min-w-0 flex-[2_1_150px]">
            <Field label={en ? 'From' : 'Van wie'}>
              <input
                type="text"
                value={draft.source}
                onChange={(field) => setDraft({ ...draft, source: field.target.value })}
                placeholder={en ? 'E.g. Theokot' : 'Bv. Theokot'}
                className={fieldClass}
                list={`extra-sources-${eventId}`}
              />
            </Field>
            <datalist id={`extra-sources-${eventId}`}>
              <option value="Theokot" />
              <option value="Vicepraeses" />
              <option value="Eigen materiaal" />
            </datalist>
          </div>
          <div className="w-20">
            <Field label={en ? 'Number' : 'Aantal'}>
              <input
                type="number"
                min={1}
                value={draft.quantity}
                onChange={(field) => setDraft({ ...draft, quantity: field.target.value })}
                className={fieldClass}
              />
            </Field>
          </div>
          <Button type="submit" className="min-h-11" disabled={pending || !ready}>
            {en ? 'Add' : 'Toevoegen'}
          </Button>
        </form>
      </div>
    </Section>
  );
}
