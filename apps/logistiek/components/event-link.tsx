'use client';

import { useState, useTransition } from 'react';
import Link from '@vtk/ui/link';
import { useRouter } from 'next/navigation';
import { Button, ConfirmDialog } from '@vtk/ui';
import { linkToEventAction } from '@/app/actions/beheer';
import { linkCollectEnGoOrderToEventAction } from '@/app/actions/collectengo';
import { AddButton, Field, fieldClass, IconButton, MetaLine, Meta, Quiet, RoundGroup } from '@/components/kit';
import { useToast } from '@vtk/ui/toast';
import type { SelectableEvent } from '@/components/event-picker';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

/**
 * Een aanvraag of rit onder een evenement hangen vanuit het beheer.
 *
 * Hoort thuis op de detailpagina en niet op het evenementscherm: daar zou je een
 * lijst van alle losse aanvragen moeten tonen om er een te vinden, terwijl je hier
 * al naar de aanvraag aan het kijken bent. Voor een rit staat het op twee
 * plekken, in de lijst Ritten en in het paneel van de transportplanning, en
 * beide gebruiken dit component met dezelfde actie.
 */
export function EventLink({
  target,
  events,
  current,
  looseName = null,
  showLabel = true,
}: {
  /** Een aanvraag, een rit, of een Collect&Go-bestelling (E5). */
  target: { kind: 'reservation' | 'transport' | 'collectengo'; id: string };
  events: SelectableEvent[];
  current: { id: string; name: string } | null;
  /**
   * Enkel bij een rit: een evenementnaam zonder koppeling. Dat is wat een lid
   * vrij intikte, of een naam die bleef staan toen "Loskoppelen" hem nog niet
   * meenam (tot september 2026). Het scherm toont hem als naam van de
   * aanvrager, met een knop om hem te wissen.
   */
  looseName?: string | null;
  /**
   * "Evenement" voor de naam zetten. Uit waar de rij al een opschrift heeft
   * ("Hoort bij evenement" in een feitenlijst); anders staat het er twee keer.
   */
  showLabel?: boolean;
}) {
  const router = useRouter();
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  function apply(eventId: string | null) {
    startTransition(async () => {
      const result = await unsentGuard.run(() =>
        target.kind === 'collectengo'
          ? linkCollectEnGoOrderToEventAction(target.id, eventId)
          : linkToEventAction({ kind: target.kind, id: target.id }, eventId)
      );
      setConfirmClear(false);
      if (result === UNSENT) return;
      if (result.ok) {
        showToast({ message: result.message ?? 'Bijgewerkt.', variant: 'success' });
        setOpen(false);
        router.refresh();
      } else {
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  }

  if (open) {
    return (
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-[1_1_220px] sm:max-w-md">
          <Field label={current ? 'Naar welk evenement?' : 'Aan welk evenement?'}>
            <select
              defaultValue={current?.id ?? ''}
              disabled={pending}
              onChange={(event) => {
                if (event.target.value && event.target.value !== current?.id) apply(event.target.value);
              }}
              className={fieldClass}
            >
              <option value="">Kies een evenement...</option>
              {events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name}
                  {event.startAt ? ` (${event.startAt})` : ''}
                </option>
              ))}
              {/* Het huidige evenement ligt buiten de lijst (ouder dan een maand):
                  zonder deze regel toont de keuzelijst "Kies een evenement..." en
                  lijkt de rit nergens aan te hangen. */}
              {current && !events.some((event) => event.id === current.id) ? (
                <option value={current.id}>{current.name}</option>
              ) : null}
            </select>
          </Field>
        </div>
        <Button type="button" variant="ghost" size="sm" className="mb-1.5" onClick={() => setOpen(false)}>
          Annuleren
        </Button>
        {events.length === 0 ? (
          <Quiet>
            Nog geen evenementen. Maak er een aan op{' '}
            <Link href="/beheer/evenementen" className="underline underline-offset-2">
              Evenementen
            </Link>
            .
          </Quiet>
        ) : null}
      </div>
    );
  }

  if (current) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span>
          {showLabel ? <span className="text-vtk-muted">Evenement </span> : null}
          <Link
            href={`/beheer/evenementen#${current.id}`}
            className="font-semibold text-vtk-ink underline decoration-vtk-yellow decoration-2 underline-offset-4"
          >
            {current.name}
          </Link>
        </span>
        <RoundGroup>
          <IconButton
            icon="edit"
            size="small"
            label="Ander evenement kiezen"
            srLabel={`Ander evenement kiezen dan ${current.name}`}
            disabled={pending}
            onClick={() => setOpen(true)}
          />
          <IconButton
            icon="unlink"
            size="small"
            label="Loskoppelen"
            srLabel={`Loskoppelen van ${current.name}`}
            disabled={pending}
            onClick={() => apply(null)}
          />
        </RoundGroup>
      </div>
    );
  }

  const name = looseName?.trim();
  return (
    <div className="grid gap-2 text-sm">
      {name ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold text-vtk-ink">{name}</span>
          <MetaLine>
            <Meta icon="person">door de aanvrager ingevuld, niet gekoppeld</Meta>
          </MetaLine>
          <IconButton
            icon="trash"
            size="small"
            label="Naam wissen"
            srLabel={`Naam wissen: ${name}`}
            disabled={pending}
            onClick={() => setConfirmClear(true)}
          />
        </div>
      ) : null}
      <AddButton onClick={() => setOpen(true)}>Aan een evenement koppelen</AddButton>
      {name ? (
        <ConfirmDialog
          open={confirmClear}
          title="Deze naam wissen?"
          description={`"${name}" verdwijnt van de rit (bij een heen- en terugrit van beide helften). Waarvoor de rit dient en al de rest blijft staan, en de oude naam blijft leesbaar in de historiek.`}
          confirmLabel="Wissen"
          cancelLabel="Annuleren"
          destructive
          pending={pending}
          onConfirm={() => apply(null)}
          onCancel={() => setConfirmClear(false)}
        />
      ) : null}
    </div>
  );
}
