'use client';

import { useMemo, useState } from 'react';
import {
  deleteCollectEnGoOrderAction,
  ignoreCollectEnGoOrderAction,
  importPastedMailAction,
  pollCollectEnGoAction,
} from '@/app/actions/collectengo';
import { Disclosure } from '@/components/disclosure';
import {
  AdminHead,
  Empty,
  Field,
  Group,
  Meta,
  Panel,
  Row,
  SearchField,
  Stack,
  Status,
  Tile,
  Toolbar,
  fieldClass,
  type StatusTone,
} from '@/components/kit';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { LogisticsIcon } from '@/components/logistics-icon';
import { SaveForm } from '@/components/ui/save-form';
import { InfoTip } from '@vtk/ui/info-tip';
import { GROCERY_STATUS_LABELS, formatEuro } from '@/lib/uitleen';

export type InboxOrder = {
  id: string;
  reservationNumber: string;
  status: 'NEW' | 'IMPORTED' | 'IGNORED';
  source: string;
  pickupFrom: Date | null;
  pickupPoint: string | null;
  receivedAt: Date;
  totalCents: number | null;
  lineCount: number;
  importedAt: Date | null;
  importedByName: string | null;
};

const PASTE_ERRORS = {
  EMPTY: 'Plak de mail of kies een .eml-bestand.',
  FILE_TOO_LARGE: 'Dat bestand is te groot; een mail blijft ruim onder 5 MB.',
  PARSE_FAILED: 'Deze mail kon niet gelezen worden als een Collect&Go-bevestiging.',
};

const STATUS_TONES: Record<InboxOrder['status'], StatusTone> = { NEW: 'wait', IMPORTED: 'ok', IGNORED: 'off' };

function dateTimeLabel(date: Date | null): string {
  if (!date) return '-';
  return new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function CollectEnGoInbox({
  orders,
  mailbox,
}: {
  orders: InboxOrder[];
  mailbox: { user: string; mailbox: string } | null;
}) {
  const [search, setSearch] = useState('');

  const needle = search.trim().replace(/\s/g, '');
  const shown = useMemo(
    () => (needle ? orders.filter((order) => order.reservationNumber.includes(needle)) : orders),
    [orders, needle]
  );
  const waiting = orders.filter((order) => order.status === 'NEW');
  const noMatch = needle.length > 0 && shown.length === 0;

  return (
    <Stack>
      <AdminHead
        title="Collect&Go"
        note={
          orders.length === 0
            ? 'De bevestigingsmails van Colruyt komen hier klaar te staan.'
            : `${waiting.length} van ${orders.length} ${orders.length === 1 ? 'mail wacht' : 'mails wachten'} op importeren`
        }
        info={
          <InfoTip label="Hoe Collect&Go inlezen werkt">
            <p>
              De bevestigingsmails van Colruyt komen hier per reservatienummer klaar te staan. Open er een om de
              bestelling in één keer aan de flesserke-voorraad toe te voegen; je duidt per lijn aan waar ze naartoe
              gaat.
            </p>
            {mailbox ? (
              <p>
                Mailbox: {mailbox.user} ({mailbox.mailbox}). De worker kijkt elke vijf minuten na.
              </p>
            ) : (
              <p>Er is geen mailbox ingesteld (COLLECTENGO_IMAP_*). Plak de mail onderaan.</p>
            )}
          </InfoTip>
        }
        actions={
          mailbox ? (
            <ConfirmActionButton
              label="Nu mails ophalen"
              action={pollCollectEnGoAction}
              successMessage="Mailbox nagekeken."
              confirm={false}
            />
          ) : null
        }
      />

      {orders.length > 0 ? (
        <Toolbar>
          <SearchField
            label="Reservatienummer"
            placeholder="Reservatienummer, bv. 40288042"
            inputMode="numeric"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </Toolbar>
      ) : null}

      <Group>
        {noMatch ? (
          <Empty>Geen mail met reservatienummer {needle}. Haal de mailbox op, of plak de mail hieronder.</Empty>
        ) : shown.length === 0 ? (
          <Empty>Er staat nog geen Collect&amp;Go-mail klaar.</Empty>
        ) : (
          <Panel label="Bestellingen">
            {shown.map((order) => (
              <Row
                key={order.id}
                href={`/beheer/collectengo/${order.id}`}
                dim={order.status === 'IGNORED'}
                lead={<Tile icon="basket" />}
                title={<span className="tabular-nums">{order.reservationNumber}</span>}
                meta={
                  <>
                    <Meta icon="clock" label="Afhaalmoment">
                      {order.pickupFrom ? `Afhalen ${dateTimeLabel(order.pickupFrom)}` : 'Geen afhaalmoment'}
                    </Meta>
                    {order.pickupPoint ? (
                      <Meta icon="pin" label="Afhaalpunt">
                        {order.pickupPoint}
                      </Meta>
                    ) : null}
                    <Meta icon="mail" label="Binnengekomen">
                      {dateTimeLabel(order.receivedAt)}
                      {order.source === 'IMAP' ? '' : ' (geplakt)'}
                    </Meta>
                  </>
                }
                middle={
                  <span className="grid justify-items-start gap-0.5">
                    <span className="text-[15px] font-semibold tabular-nums text-vtk-ink">
                      {order.totalCents !== null ? formatEuro(order.totalCents) : 'Totaal onbekend'}
                    </span>
                    <span className="text-[13px] text-vtk-muted">
                      {order.lineCount} {order.lineCount === 1 ? 'lijn' : 'lijnen'}
                    </span>
                  </span>
                }
                side={
                  <span className="grid justify-items-start gap-0.5">
                    <Status tone={STATUS_TONES[order.status]}>{GROCERY_STATUS_LABELS[order.status]}</Status>
                    {order.importedAt ? (
                      <span className="text-[12.5px] text-vtk-muted">
                        {dateTimeLabel(order.importedAt)}
                        {order.importedByName ? ` door ${order.importedByName}` : ''}
                      </span>
                    ) : null}
                  </span>
                }
                actions={<OrderRowActions order={order} />}
              />
            ))}
          </Panel>
        )}
      </Group>

      <Disclosure
        title="Mail zelf toevoegen"
        summary="Voor een bevestiging die op een ander adres toekwam."
        open={waiting.length === 0}
      >
        <SaveForm
          action={importPastedMailAction}
          submitLabel="Mail inlezen"
          savingLabel="Inlezen..."
          savedMessage="Mail ingelezen."
          errorMessages={PASTE_ERRORS}
          className="grid gap-4"
        >
          <Field label="Mailtekst" hint="De tekst van de mail of de HTML-bron. Je komt daarna meteen in het importscherm.">
            <textarea name="mail" rows={8} placeholder="Bedankt voor je reservatie ..." className={fieldClass} />
          </Field>
          <Field label="Of een .eml-bestand">
            <input
              type="file"
              name="file"
              accept=".eml,message/rfc822,text/plain,text/html"
              className="text-sm text-vtk-body file:mr-3 file:min-h-10 file:cursor-pointer file:rounded-full file:border file:border-solid file:border-vtk-navy/15 file:bg-vtk-surface file:px-4 file:text-sm file:font-semibold file:text-vtk-ink"
            />
          </Field>
        </SaveForm>
      </Disclosure>
    </Stack>
  );
}

function OrderRowActions({ order }: { order: InboxOrder }) {
  return (
    <>
      {order.status === 'NEW' ? (
        <ConfirmActionButton
          label={`Terzijde schuiven: ${order.reservationNumber}`}
          action={ignoreCollectEnGoOrderAction.bind(null, order.id)}
          successMessage="Bestelling terzijde geschoven."
          confirm={false}
          icon={<LogisticsIcon name="hide" className="h-4 w-4" />}
        />
      ) : (
        // De plaats van die knop, anders verspringen de kolommen van rij tot rij.
        <span aria-hidden className="hidden w-8 @min-[721px]/kit:block" />
      )}
      <ConfirmActionButton
        label={`Verwijderen: ${order.reservationNumber}`}
        confirmLabel="Bestelling verwijderen"
        action={deleteCollectEnGoOrderAction.bind(null, order.id)}
        successMessage="Bestelling verwijderd."
        destructive
        dialogTitle="Deze mail verwijderen?"
        dialogDescription={
          order.status === 'IMPORTED'
            ? `De ingelezen mail van ${order.reservationNumber} verdwijnt, met de prijzen erin. De ladingen die je ermee toevoegde blijven gewoon in de voorraad staan.`
            : `De ingelezen mail van ${order.reservationNumber} verdwijnt, met haar ${order.lineCount} lijnen. Er is nog niets in de voorraad gezet, dus daar verandert niets aan.`
        }
        icon={<LogisticsIcon name="trash" className="h-4 w-4" />}
      />
    </>
  );
}
