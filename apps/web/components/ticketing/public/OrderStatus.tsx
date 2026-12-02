"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "@/components/ui/Link";
import Image from "next/image";
import { trackTicketPurchased } from "@/lib/analytics-client";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  CircleDashed,
  Clock3,
  MailCheck,
  MapPin,
  RefreshCw,
  RotateCcw,
  Smartphone,
  TicketCheck,
  XCircle,
} from "lucide-react";
import { TicketPass } from "./TicketPass";
import { PaymentMethodChooser, type PaymentMethodChoice } from "./PaymentMethodChooser";
import {
  formatTicketDate,
  formatTicketOrderStatus,
  formatTicketPrice,
  type PublicOrder,
} from "./types";
import { withSource } from "@/lib/ticketing/source";

type StatusPayload = PublicOrder | { order?: PublicOrder; error?: string; message?: string };
const TERMINAL = new Set([
  "PAID",
  "PARTIALLY_REFUNDED",
  "PAYMENT_FAILED",
  "CANCELLED",
  "EXPIRED",
  "REFUNDED",
]);

const TEXT = {
  nl: {
    tickets: "Tickets",
    order: "Bestelling",
    orderPanel: "Je bestelling",
    total: "Totaal",
    buyer: "Koper",
    confirmationTo: "Bevestiging naar",
    status: "Status",
    paidTitle: "Je tickets zijn klaar",
    paidLead: "Een bevestiging is verstuurd naar",
    reservedTitle: "Je tickets staan klaar",
    reservedLead: "Ze blijven gereserveerd tot je betaling rond is.",
    processingTitle: "We verwerken je betaling",
    processingLead: "Dit wordt automatisch bijgewerkt. Je mag deze pagina open laten staan.",
    failedTitle: "De bestelling is niet voltooid",
    failedLead: "Er werden geen geldige tickets uitgegeven voor deze bestelling.",
    passes: "Jouw toegangsbewijzen",
    ticket: "ticket",
    ticketsPlural: "tickets",
    inMailbox: "Dezelfde tickets vind je ook in je mailbox.",
    waitingTitle: "Je toegangsbewijzen verschijnen hier",
    waitingLead:
      "Zodra je betaling rond is, staan de QR-codes op deze pagina en in je mailbox.",
    noneTitle: "Er zijn geen tickets uitgegeven",
    noneLead:
      "De betaling is afgebroken of verlopen, en de plaatsen zijn weer vrijgegeven.",
    orderAgain: "Opnieuw bestellen",
    waitingProvider: "Wachten op bevestiging van de betaalprovider",
    pollFailed: "De status kon even niet worden opgehaald. We proberen opnieuw.",
    refresh: "Vernieuwen",
    myTickets: "Mijn tickets",
    allEvents: "Naar alle events",
    openBancontactTitle: "Je Bancontact-betaling staat nog open",
    openBancontactLead:
      "Al betaald in de app? Dan verschijnen je tickets hier vanzelf. Anders ga je verder waar je was.",
    openBancontactAction: "Terug naar je QR-code",
    holderTitle: "Je ticket is klaar",
    holderLead: "Je kreeg dit ticket overgedragen. Het staat op je account en zit ook in je mailbox.",
    holderPassesTitle: "Overgedragen aan jou",
    boughtBy: "Gekocht door",
    allTransferredTitle: "Je tickets zijn overgedragen",
    allTransferredLead: "Deze bestelling is betaald, maar de tickets staan nu bij een ander account.",
    transferredAway: (n: number) =>
      n === 1
        ? "1 ticket van deze bestelling is overgedragen aan een ander account. Je ziet het hier niet meer, en de QR-code die je ervan had, werkt niet meer."
        : `${n} tickets van deze bestelling zijn overgedragen aan een ander account. Je ziet ze hier niet meer, en de QR-codes die je ervan had, werken niet meer.`,
  },
  en: {
    tickets: "Tickets",
    order: "Order",
    orderPanel: "Your order",
    total: "Total",
    buyer: "Buyer",
    confirmationTo: "Confirmation to",
    status: "Status",
    paidTitle: "Your tickets are ready",
    paidLead: "A confirmation was sent to",
    reservedTitle: "Your tickets are reserved",
    reservedLead: "They stay reserved until your payment goes through.",
    processingTitle: "We are processing your payment",
    processingLead: "This page updates automatically. You can leave it open.",
    failedTitle: "The order was not completed",
    failedLead: "No valid tickets were issued for this order.",
    passes: "Your admission tickets",
    ticket: "ticket",
    ticketsPlural: "tickets",
    inMailbox: "The same tickets are also in your inbox.",
    waitingTitle: "Your admission tickets appear here",
    waitingLead: "As soon as your payment goes through, the QR codes show up here and in your inbox.",
    noneTitle: "No tickets were issued",
    noneLead: "The payment was cancelled or expired, and the seats were released.",
    orderAgain: "Order again",
    waitingProvider: "Waiting for payment confirmation",
    pollFailed: "We could not refresh the status. Retrying automatically.",
    refresh: "Refresh",
    myTickets: "My tickets",
    allEvents: "All events",
    openBancontactTitle: "Your Bancontact payment is still open",
    openBancontactLead:
      "Already paid in the app? Your tickets will show up here on their own. Otherwise, continue where you left off.",
    openBancontactAction: "Back to your QR code",
    holderTitle: "Your ticket is ready",
    holderLead: "This ticket was transferred to you. It is on your account and also in your inbox.",
    holderPassesTitle: "Transferred to you",
    boughtBy: "Bought by",
    allTransferredTitle: "Your tickets were transferred",
    allTransferredLead: "This order is paid, but its tickets are now on another account.",
    transferredAway: (n: number) =>
      n === 1
        ? "1 ticket from this order was transferred to another account. You no longer see it here, and the QR code you had for it no longer works."
        : `${n} tickets from this order were transferred to another account. You no longer see them here, and the QR codes you had for them no longer work.`,
  },
} as const;

function isOrder(value: StatusPayload): value is PublicOrder {
  return "id" in value && typeof value.id === "string";
}

/**
 * De bestelpagina: de donkere paginakop met de status, links de
 * toegangsbewijzen en rechts het bestelpaneel.
 *
 * De kop, de kolommen en dat paneel zijn dezelfde als op de ticketpagina van
 * het event (`vtk-event.css`, `vtk-ticket-shop.css`): het paneel dat daar je
 * winkelmandje droeg, draagt hier je bestelling. Zie docs/design-decisions.md.
 */
export function OrderStatus({
  initialOrder,
  locale,
  paymentChoice,
  openBancontact,
  appleWalletDevice = false,
}: {
  initialOrder: PublicOrder;
  locale: "nl" | "en";
  /** Ontbreekt of `single`: er valt niets te kiezen en er komt geen keuzeblok. */
  paymentChoice?: PaymentMethodChoice;
  /**
   * Een Bancontact-betaling van deze bestelling die nog leeft, met hoe lang
   * haar QR nog geldt (null: onbekend). De server geeft ze enkel mee zolang ze
   * niet vervallen is.
   */
  openBancontact?: { paymentId: string; expiresInMs: number | null } | null;
  /**
   * Of het toestel een Apple Wallet-pas kan toevoegen, bepaald op de server uit
   * de user-agent (`canAddToAppleWallet`), zodat het badge niet na het laden
   * verschijnt of verdwijnt.
   */
  appleWalletDevice?: boolean;
}) {
  const base = locale === "nl" ? "" : "/en";
  const t = TEXT[locale];
  const [order, setOrder] = useState(initialOrder);
  // Na een overdracht hertekent de server de pagina met een nieuwe bestelling;
  // de staat volgt die, anders bleef het overgedragen ticket hier staan.
  const [seenInitialOrder, setSeenInitialOrder] = useState(initialOrder);
  if (seenInitialOrder !== initialOrder) {
    setSeenInitialOrder(initialOrder);
    setOrder(initialOrder);
  }
  const holder = order.viewerRole === "holder";
  const transferredAway = order.transferredAway ?? 0;
  const allTransferred = !holder && transferredAway > 0 && order.tickets.length === 0;
  const [pollError, setPollError] = useState(false);
  // Welke betaling vervallen is, en niet enkel dát er een verviel: komt er
  // zonder herladen een nieuwe QR binnen, dan hoort de weg ernaartoe er weer
  // te staan. Zoals in `BancontactPayment`.
  const [expiredBancontactId, setExpiredBancontactId] = useState<string | null>(null);
  const openBancontactId = openBancontact?.paymentId ?? null;
  // Hoe lang de QR nog geldt, gemeten op de klok van de server: met een
  // absoluut tijdstip verborg een telefoon waarvan de klok voorloopt dit blok
  // meteen.
  const openBancontactExpiresInMs = openBancontact?.expiresInMs ?? null;

  // De QR vervalt terwijl de pagina openstaat: dan valt de weg terug ernaar weg.
  useEffect(() => {
    if (!openBancontactId || openBancontactExpiresInMs == null) return;
    const timer = setTimeout(
      () => setExpiredBancontactId(openBancontactId),
      Math.max(openBancontactExpiresInMs, 0)
    );
    return () => clearTimeout(timer);
  }, [openBancontactId, openBancontactExpiresInMs]);

  useEffect(() => {
    if (TERMINAL.has(order.status)) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    async function poll() {
      try {
        const response = await fetch(`/api/tickets/orders/${initialOrder.id}/status`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json()) as StatusPayload;
        if (!response.ok) throw new Error("status request failed");
        const nextOrder = isOrder(payload) ? payload : payload.order;
        if (!nextOrder) throw new Error("missing order");
        if (!cancelled) {
          setOrder(nextOrder);
          setPollError(false);
          if (!TERMINAL.has(nextOrder.status)) timer = setTimeout(poll, 2500);
        }
      } catch (error) {
        if (!cancelled && !(error instanceof DOMException && error.name === "AbortError")) {
          setPollError(true);
          timer = setTimeout(poll, 5000);
        }
      }
    }

    timer = setTimeout(poll, 1200);
    return () => {
      cancelled = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [initialOrder.id, order.status]);

  const paid = order.status === "PAID" || order.status === "PARTIALLY_REFUNDED";
  const failed = ["PAYMENT_FAILED", "CANCELLED", "EXPIRED", "REFUNDED"].includes(order.status);
  // Zolang de bestelling op betaling wacht, mag de koper (opnieuw) kiezen: een
  // afgebroken betaling laat de bestelling staan, en dan is dit de weg terug.
  // Met maar één betaalwijze enkel wanneer er geen betaling meer loopt: zolang
  // er wel een loopt, wacht deze pagina op de provider. Zonder die
  // uitzondering bleef wie zijn enige betaalwijze afbrak een halfuur op "We
  // verwerken je betaling" staan, met zijn plaatsen vast en zonder knop.
  const canChoosePayment =
    order.status === "PENDING_PAYMENT" &&
    paymentChoice != null &&
    paymentChoice.options.length > 0 &&
    (paymentChoice.variant !== "single" || !order.paymentOpen);
  const tone = paid ? "ok" : failed ? "bad" : "wait";
  const showOpenBancontact =
    order.status === "PENDING_PAYMENT" &&
    openBancontactId != null &&
    expiredBancontactId !== openBancontactId;
  const trackedRef = useRef(false);

  useEffect(() => {
    if (paid && !holder && !trackedRef.current) {
      trackedRef.current = true;
      trackTicketPurchased({
        eventSlug: order.event.slug ?? "",
        ticketCount: order.tickets.length,
      });
    }
  }, [paid, holder, order.event.slug, order.tickets.length]);

  const title = paid
    ? holder
      ? t.holderTitle
      : allTransferred
        ? t.allTransferredTitle
        : t.paidTitle
    : failed
      ? t.failedTitle
      : canChoosePayment
        ? t.reservedTitle
        : t.processingTitle;
  const lead = paid
    ? holder
      ? t.holderLead
      : allTransferred
        ? t.allTransferredLead
        : `${t.paidLead} ${order.buyerEmail}.`
    : failed
      ? t.failedLead
      : canChoosePayment
        ? t.reservedLead
        : t.processingLead;
  const orderAgainHref = order.event.slug
    ? withSource(`${base}/tickets/${order.event.slug}`, "bestelling")
    : `${base}/tickets`;

  const mainBlock = (
    <div className="tshop-main" key="main">
      {pollError && !failed ? (
        <p className="torder-warning" role="status">
          <AlertTriangle size={18} aria-hidden="true" />
          {t.pollFailed}
        </p>
      ) : null}

      {paid && order.event.confirmationMessage ? (
        <p className="torder-message">{order.event.confirmationMessage}</p>
      ) : null}

      {paid && transferredAway > 0 ? (
        <p className="torder-message" role="status">
          {t.transferredAway(transferredAway)}
        </p>
      ) : null}

      {paid && allTransferred ? null : paid && order.tickets.length > 0 ? (
        <section aria-labelledby="issued-tickets-title">
          <div className="torder-section-head">
            <span className="torder-eyebrow">
              {order.tickets.length}{" "}
              {order.tickets.length === 1 ? t.ticket : t.ticketsPlural}
            </span>
            <h2 id="issued-tickets-title" className="tshop-heading">
              {holder ? t.holderPassesTitle : t.passes}
            </h2>
          </div>
          <div className="ticket-pass-list">
            {order.tickets.map((ticket) => (
              <TicketPass
                key={ticket.id}
                ticket={ticket}
                locale={locale}
                eventTitle={order.event.title}
                eventDate={order.event.startsAt}
                eventLocation={order.event.location}
                appleWalletDevice={appleWalletDevice}
              />
            ))}
          </div>
          <p className="torder-mail">
            <MailCheck size={18} aria-hidden="true" />
            {t.inMailbox}
          </p>
        </section>
      ) : (
        <section className="torder-wait" data-tone={tone}>
          <span className="torder-wait-icon">
            {failed ? (
              <XCircle size={24} aria-hidden="true" />
            ) : (
              <CircleDashed className="is-spinning" size={24} aria-hidden="true" />
            )}
          </span>
          <h2>{failed ? t.noneTitle : t.waitingTitle}</h2>
          <p>{failed ? t.noneLead : t.waitingLead}</p>
          {failed ? (
            <Link className="ticket-primary-button" href={orderAgainHref}>
              <RotateCcw size={17} aria-hidden="true" />
              {t.orderAgain}
            </Link>
          ) : null}
        </section>
      )}
    </div>
  );

  const panelBlock = (
    <aside className="tshop-panel torder-panel" key="panel" aria-labelledby="torder-panel-title">
      <div className="tshop-panel-head">
        <h2 id="torder-panel-title">{t.orderPanel}</h2>
        <small>{order.orderNumber}</small>
      </div>

      <div className="torder-event">
        <span className="torder-poster">
          {order.event.poster ? (
            <Image
              src={order.event.poster.src}
              alt=""
              fill
              sizes="88px"
              style={{ objectFit: "cover", objectPosition: order.event.poster.position }}
            />
          ) : null}
        </span>
        <div>
          <strong>{order.event.title}</strong>
          <span>
            <CalendarDays size={14} aria-hidden="true" />
            {formatTicketDate(order.event.startsAt, locale)}
          </span>
          {order.event.location ? (
            <span>
              <MapPin size={14} aria-hidden="true" />
              {order.event.location}
            </span>
          ) : null}
        </div>
      </div>

      {order.lines.length > 0 ? (
        <ul className="torder-lines">
          {order.lines.map((line) => (
            <li key={line.key}>
              <i>{line.quantity}&times;</i>
              <span>
                {line.name}
                {/* De stukprijs enkel bij meer dan één: anders staat er
                    twee keer hetzelfde bedrag onder elkaar. */}
                {line.quantity > 1 ? (
                  <small>
                    {formatTicketPrice(line.unitPriceCents, order.currency, locale)}{" "}
                    {locale === "nl" ? "per stuk" : "each"}
                  </small>
                ) : null}
              </span>
              <b>{formatTicketPrice(line.totalCents, order.currency, locale)}</b>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="tshop-total">
        <span>{t.total}</span>
        <strong>{formatTicketPrice(order.totalCents, order.currency, locale)}</strong>
      </div>

      <dl className="torder-facts">
        <div>
          <dt>{holder ? t.boughtBy : t.buyer}</dt>
          <dd>{order.buyerName}</dd>
        </div>
        {order.buyerEmail ? (
          <div>
            <dt>{t.confirmationTo}</dt>
            <dd>
              {/* Past een adres toch niet, dan breekt het voor de @ en niet
                  voor de laatste letter. */}
              {order.buyerEmail.split("@").map((part, i) => (
                <Fragment key={i}>
                  {i > 0 ? (
                    <>
                      <wbr />@
                    </>
                  ) : null}
                  {part}
                </Fragment>
              ))}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{t.status}</dt>
          <dd>
            <span className="torder-chip" data-tone={tone}>
              {formatTicketOrderStatus(order.status, locale)}
            </span>
          </dd>
        </div>
      </dl>

      {showOpenBancontact ? (
        <div className="torder-open-payment">
          <div>
            <strong>{t.openBancontactTitle}</strong>
            <p>{t.openBancontactLead}</p>
          </div>
          <Link
            className="ticket-primary-button"
            href={`${base}/tickets/bestelling/${order.id}/bancontact`}
          >
            <Smartphone size={17} aria-hidden="true" />
            {t.openBancontactAction}
          </Link>
        </div>
      ) : null}

      {canChoosePayment ? (
        <PaymentMethodChooser orderId={order.id} locale={locale} choice={paymentChoice} />
      ) : null}

      {!paid && !failed && !canChoosePayment ? (
        <p className="torder-processing">
          <Clock3 size={17} aria-hidden="true" />
          {t.waitingProvider}
        </p>
      ) : null}

      <div className="torder-actions">
        <Link className="ticket-secondary-button" href={`${base}/account#mijn-vtk-tickets`}>
          <TicketCheck size={17} aria-hidden="true" />
          {t.myTickets}
        </Link>
        <Link className="ticket-secondary-button" href={`${base}/tickets`}>
          <ArrowLeft size={17} aria-hidden="true" />
          {t.allEvents}
        </Link>
        {pollError ? (
          <button
            type="button"
            className="ticket-secondary-button"
            onClick={() => window.location.reload()}
          >
            <RefreshCw size={17} aria-hidden="true" />
            {t.refresh}
          </button>
        ) : null}
      </div>
    </aside>
  );

  return (
    <>
      {/* Dezelfde kop als de ticketpagina van het event, met de status van de
          bestelling in plaats van organisator en locatie. */}
      <header
        className="vtk-page-head vtk-event-head torder-head"
        aria-live="polite"
        aria-atomic="true"
      >
        <div>
          <div className="vtk-page-kicker">
            <Link href={`${base}/tickets`} className="vtk-link">
              {t.tickets}
            </Link>{" "}
            · {order.event.title}
          </div>
          <h1 className="vtk-page-title">{title}</h1>
          <p className="vtk-page-subtitle">{lead}</p>
        </div>
        <div className="vtk-event-meta">
          <div className="torder-total">
            <span>
              {t.order} {order.orderNumber}
            </span>
            <b>{formatTicketPrice(order.totalCents, order.currency, locale)}</b>
            <em data-tone={tone}>
              {paid ? (
                <CheckCircle2 size={15} aria-hidden="true" />
              ) : failed ? (
                <XCircle size={15} aria-hidden="true" />
              ) : (
                <Clock3 size={15} aria-hidden="true" />
              )}
              {formatTicketOrderStatus(order.status, locale)}
            </em>
          </div>
        </div>
      </header>

      <div className="tshop-shell">
        {/* Op een smal scherm staan de tickets eerst als de bestelling betaald
            is; wie nog moet betalen, krijgt het paneel eerst in DOM-volgorde.
            Op breed scherm plaatst CSS Grid altijd hoofdinhoud links en paneel
            rechts. */}
        <div className="tshop torder">
          {paid ? (
            <>
              {mainBlock}
              {panelBlock}
            </>
          ) : (
            <>
              {panelBlock}
              {mainBlock}
            </>
          )}
        </div>
      </div>
    </>
  );
}
