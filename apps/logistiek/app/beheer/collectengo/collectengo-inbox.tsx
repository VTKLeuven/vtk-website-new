'use client';

import { useMemo, useState } from 'react';
import Link from '@vtk/ui/link';
import {
  deleteCollectEnGoOrderAction,
  importPastedMailAction,
  pollCollectEnGoAction,
  saveCollectEnGoGmailAction,
} from '@/app/actions/collectengo';
import { Disclosure } from '@/components/disclosure';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import {
  AdminHead,
  Empty,
  Field,
  Group,
  GroupTitle,
  IconLink,
  Notice,
  SearchField,
  Stack,
  Toolbar,
  fieldClass,
} from '@/components/kit';
import { InfoTip } from '@vtk/ui/info-tip';
import { LogisticsIcon } from '@/components/logistics-icon';
import { SaveForm } from '@/components/ui/save-form';

export type InboxOrder = {
  id: string;
  reservationNumber: string;
  source: string;
  pickupFrom: Date | null;
  pickupPoint: string | null;
  receivedAt: Date;
  lineCount: number;
  /** Het evenement waar de boodschappen bij horen (E5). */
  eventName: string | null;
  /** De aanvraag die dit ordernummer meegaf (M10). */
  reservation: { id: string; eventName: string } | null;
};

const PASTE_ERRORS = {
  EMPTY: 'Plak de mail of kies een .eml-bestand.',
  FILE_TOO_LARGE: 'Dat bestand is te groot; een mail blijft ruim onder 5 MB.',
  PARSE_FAILED: 'Deze mail kon niet gelezen worden als een Collect&Go-bevestiging.',
};

const GMAIL_ERRORS = {
  MAILBOX_INVALID: 'Dat is geen mailadres. Laat het veld leeg voor het account van de Google-koppeling.',
  SINCE_INVALID: 'Kies een geldige startdatum.',
  SINCE_FUTURE: 'De startdatum ligt in de toekomst; kies vandaag of vroeger.',
};

export type GmailView = {
  googleConfigured: boolean;
  defaultMailbox: string | null;
  enabled: boolean;
  /** Leeg = het account van de Google-koppeling. */
  mailbox: string;
  sinceValue: string;
  since: Date | null;
  lastRunAt: Date | null;
  lastError: string | null;
  unreadable: string[];
};

/** "Geplakt" of "Mailbox": IMAP en Gmail zijn voor het team dezelfde mailbox. */
function sourceLabel(source: string): string {
  return source === 'PASTE' ? 'Geplakt' : 'Mailbox';
}

function dateLabel(date: Date | null): string {
  if (!date) return '-';
  return new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
}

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
  gmail,
}: {
  orders: InboxOrder[];
  mailbox: { user: string; mailbox: string } | null;
  gmail: GmailView;
}) {
  const gmailMailbox = gmail.mailbox || gmail.defaultMailbox || '';
  const canPoll = mailbox !== null || gmail.enabled;
  const [search, setSearch] = useState('');

  const needle = search.trim().replace(/\s/g, '');
  const shown = useMemo(
    () => (needle ? orders.filter((order) => order.reservationNumber.includes(needle)) : orders),
    [orders, needle]
  );
  const noMatch = needle.length > 0 && shown.length === 0;

  return (
    <Stack>
      <AdminHead
        title="Collect&Go"
        note={
          gmail.enabled
            ? `Gmail: ${gmailMailbox}, mails vanaf ${dateLabel(gmail.since)}`
            : mailbox
              ? `Mailbox: ${mailbox.user} (${mailbox.mailbox})`
              : 'Er wordt geen mailbox gelezen. Zet Gmail aan hieronder, of plak de mail.'
        }
        info={
          <InfoTip label="Hoe Collect&Go werkt">
            <p>
              Elke post bestelt zelf met het gedeelde account; de bevestigingsmails komen hier binnen. Een bestelling
              hoort bij het evenement en staat op zijn materiaallijst, en gaat niet in de flesserke-voorraad.
            </p>
            <p>
              Is er na het evenement iets over, kies dan Overschot scannen: bij een onbekende streepjescode staan de
              producten van de bestelling klaar.
            </p>
            {canPoll ? <p>De worker kijkt elke vijf minuten na.</p> : null}
          </InfoTip>
        }
        actions={
          canPoll ? (
            <ConfirmActionButton
              label="Nu mails ophalen"
              action={pollCollectEnGoAction}
              successMessage="Mailbox nagekeken."
              confirm={false}
              variant="secondary"
            />
          ) : null
        }
      />

      <GmailPanel gmail={gmail} />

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
        <GroupTitle title="Bestellingen" count={shown.length} />
        {noMatch ? (
          <Empty>Geen mail met reservatienummer {needle}. Haal de mailbox op, of plak de mail hieronder.</Empty>
        ) : shown.length === 0 ? (
          <Empty>Er is nog geen Collect&amp;Go-mail binnen.</Empty>
        ) : null}

        {shown.length > 0 ? (
          <>
        <ul className="kit-panel md:!hidden">
          {shown.map((order) => (
            <li key={order.id} className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link
                    href={`/beheer/collectengo/${order.id}`}
                    className="text-base font-semibold tabular-nums text-vtk-ink underline-offset-2 hover:underline"
                  >
                    {order.reservationNumber}
                  </Link>
                  <p className="text-xs text-vtk-muted">{order.pickupPoint ?? sourceLabel(order.source)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <OrderRowActions order={order} />
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
                <dt className="text-vtk-muted">Afhaalmoment</dt>
                <dd className="text-vtk-ink">{dateTimeLabel(order.pickupFrom)}</dd>
                <dt className="text-vtk-muted">Evenement</dt>
                <dd className="text-vtk-ink">
                  <OrderActivity order={order} />
                </dd>
                <dt className="text-vtk-muted">Producten</dt>
                <dd className="tabular-nums text-vtk-ink">{order.lineCount}</dd>
                <dt className="text-vtk-muted">Binnengekomen</dt>
                <dd className="text-vtk-ink">{dateTimeLabel(order.receivedAt)}</dd>
              </dl>
            </li>
          ))}
        </ul>

        <div className="kit-table-wrap !hidden md:!block">
          <table className="kit-table min-w-[46rem]">
            <thead>
              <tr>
                <th scope="col">Reservatienummer</th>
                <th scope="col">Afhaalmoment</th>
                <th scope="col">Evenement of aanvraag</th>
                <th scope="col">Producten</th>
                <th scope="col">Binnengekomen</th>
                <th scope="col">
                  <span className="sr-only">Acties</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((order) => (
                <tr key={order.id}>
                  <td>
                    <Link
                      href={`/beheer/collectengo/${order.id}`}
                      className="font-medium tabular-nums text-vtk-ink underline-offset-2 hover:underline"
                    >
                      {order.reservationNumber}
                    </Link>
                    <span className="block text-xs text-vtk-muted">{order.pickupPoint ?? sourceLabel(order.source)}</span>
                  </td>
                  <td className="tabular-nums">{dateTimeLabel(order.pickupFrom)}</td>
                  <td>
                    <OrderActivity order={order} />
                  </td>
                  <td className="tabular-nums">{order.lineCount}</td>
                  <td className="tabular-nums">{dateTimeLabel(order.receivedAt)}</td>
                  <td>
                    <div className="flex items-center justify-end gap-1">
                      <OrderRowActions order={order} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
          </>
        ) : null}
      </Group>

      <Disclosure title="Mail zelf toevoegen" summary="Voor een bevestiging die niet vanzelf binnenkwam." open={orders.length === 0}>
        <SaveForm
          action={importPastedMailAction}
          submitLabel="Mail inlezen"
          savingLabel="Inlezen..."
          savedMessage="Mail ingelezen."
          errorMessages={PASTE_ERRORS}
          className="grid gap-4"
        >
          <p className="max-w-2xl text-sm leading-6 text-vtk-body">
            Kwam de mail op een privéadres toe, of herkende de site ze niet? Plak ze hier (de tekst van de mail, of de
            HTML-bron), of kies het opgeslagen <code>.eml</code>-bestand. Je komt daarna op de pagina van de bestelling.
          </p>
          <Field label="Mailtekst">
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

/** Het evenement van de bestelling, anders de aanvraag die het nummer meegaf. */
function OrderActivity({ order }: { order: InboxOrder }) {
  if (order.eventName) return <>{order.eventName}</>;
  if (order.reservation) {
    return (
      <>
        {order.reservation.eventName} <span className="text-vtk-muted">(aanvraag)</span>
      </>
    );
  }
  return <span className="text-vtk-muted">Niet gekoppeld</span>;
}

function OrderRowActions({ order }: { order: InboxOrder }) {
  return (
    <>
      <IconLink
        href={`/beheer/flesserke/scannen?bestelling=${order.id}`}
        icon="scan"
        size="small"
        label="Overschot scannen"
        srLabel={`Overschot scannen: bestelling ${order.reservationNumber}`}
      />
      <ConfirmActionButton
        label="Verwijderen"
        srLabel={`Verwijderen: bestelling ${order.reservationNumber}`}
        confirmLabel="Bestelling verwijderen"
        action={deleteCollectEnGoOrderAction.bind(null, order.id)}
        successMessage="Bestelling verwijderd."
        destructive
        dialogTitle={`Bestelling ${order.reservationNumber} verwijderen?`}
        dialogDescription={
          <>
            <p>
              Weg: de ingelezen mail met haar {order.lineCount} producten
              {order.eventName || order.reservation
                ? ', en daarmee die producten op de materiaallijst van het evenement en de aanvraag'
                : ''}
              .
            </p>
            <p className="mt-2">
              Blijft: wat je al als overschot scande, staat in de flesserke-voorraad, en de gekoppelde streepjescodes
              blijven gekoppeld.
            </p>
          </>
        }
        icon={<LogisticsIcon name="trash" className="h-4 w-4" />}
      />
    </>
  );
}

/**
 * Gmail als bron (zie `lib/collectengo/gmail.ts`): aan of uit, welke mailbox en
 * vanaf wanneer, en wat de laatste ronde zag. Dicht zodra Gmail aan staat; dan
 * zegt de samenvatting genoeg.
 */
function GmailPanel({ gmail }: { gmail: GmailView }) {
  const mailbox = gmail.mailbox || gmail.defaultMailbox || '';
  const summary = gmail.enabled
    ? `Aan: ${mailbox}, vanaf ${dateLabel(gmail.since)}${gmail.lastError ? '. Laatste ronde mislukt' : ''}`
    : 'Uit';
  return (
    <Disclosure title="Mails uit Gmail lezen" summary={summary} open={!gmail.enabled || gmail.lastError !== null}>
      <div className="grid gap-4">
        <p className="max-w-2xl text-sm leading-6 text-vtk-body">
          Iedereen bestelt met het gedeelde account op transport@vtk.be, een alias van logistiek@vtk.be. De
          bevestiging komt zo ook toe bij het account van de Google-koppeling
          {gmail.defaultMailbox ? ` (${gmail.defaultMailbox})` : ''}, en daar leest de site ze. Enkel mails van
          Collect&Go; er wordt niets als gelezen gemarkeerd.
        </p>

        {!gmail.googleConfigured ? (
          <Notice size="small">
            vtk.be heeft geen Google-koppeling, dus deze site kan geen mail lezen. Die stelt IT in op /admin/google.
          </Notice>
        ) : null}

        {gmail.enabled && gmail.lastError ? (
          <Notice tone="danger" size="small" role="alert">
            Laatste ronde ({dateTimeLabel(gmail.lastRunAt)}): {gmail.lastError}
          </Notice>
        ) : gmail.enabled && gmail.lastRunAt ? (
          <p className="text-xs text-vtk-muted">Laatst nagekeken: {dateTimeLabel(gmail.lastRunAt)}.</p>
        ) : null}

        {gmail.unreadable.length > 0 ? (
          <div className="text-sm text-vtk-body">
            <p className="font-medium text-vtk-ink">Mails van Collect&Go die geen bevestiging leken</p>
            <p className="text-xs text-vtk-muted">Was het toch een bestelling? Plak die mail hieronder.</p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {gmail.unreadable.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <SaveForm
          action={saveCollectEnGoGmailAction}
          submitLabel="Opslaan"
          savingLabel="Opslaan..."
          savedMessage="Opgeslagen."
          errorMessages={GMAIL_ERRORS}
          className="grid gap-3"
        >
          <label className="flex items-start gap-2 text-sm text-vtk-ink">
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={gmail.enabled}
              disabled={!gmail.googleConfigured}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              <span className="font-medium">Bevestigingen uit Gmail lezen</span>
              <span className="block text-xs text-vtk-muted">
                Elke vijf minuten, en meteen na het opslaan. Zet dit enkel aan op de site die het team echt
                gebruikt: een tweede site zou dezelfde bestellingen ook binnenhalen.
              </span>
            </span>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mailbox" hint="Leeg: het account van de Google-koppeling.">
              <input
                type="email"
                name="mailbox"
                defaultValue={gmail.mailbox}
                placeholder={gmail.defaultMailbox ?? 'naam@vtk.be'}
                autoComplete="off"
                className={fieldClass}
              />
            </Field>
            <Field
              label="Mails vanaf"
              hint="Vroegere mails blijven liggen. Een bestelling die al geplakt was, kan van vóór die dag een tweede keer binnenkomen."
            >
              <input type="date" name="since" defaultValue={gmail.sinceValue} className={fieldClass} />
            </Field>
          </div>
        </SaveForm>
      </div>
    </Disclosure>
  );
}
