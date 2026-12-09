import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import Link from "@/components/ui/Link";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { InfoTip } from "@/components/ui/InfoTip";
import { listAccountingCodes } from "@/lib/accounting/server";
import { statusLabel } from "@/components/ticketing/admin/format";
import { paramGetter } from "@/lib/inkomsten/transactionFilter";
import { listTicketCodeReview, TICKET_CODE_PAGE, type TicketCodeRow, type TicketCodeView } from "@/lib/inkomsten/ticketCodesServer";
import {
  approveTicketCodeAction,
  approveTicketCodesAction,
  withdrawTicketCodeApprovalAction,
  type TicketCodeErrorCode,
} from "@/app/actions/ticketCodes";
import { incomeErrorMessages } from "../messages";
import { TicketCodeTable, type TicketCodeItem } from "./TicketCodeTable";

/**
 * Elke ticketverkoop met de boekhoudcode die ze bij het aanmaken kreeg, om goed
 * te keuren of te verbeteren (Dopl WEBSITE-96). Ook concepten: zo ziet Beheer
 * de code liefst voor de eerste bestelling. Zie docs/inkomsten.md,
 * "Ticketverkopen".
 */
export default async function TicketCodesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";
  const base = nl ? "" : "/en";
  const session = await requirePermission("income.manage");
  // Beheer heeft niet altijd rechten in het ticketbeheer; een link die daar op
  // een weigering uitkomt, helpt niemand.
  const canOpenTickets = session.user.isSuperAdmin || session.permissions.includes("tickets.manageAll");

  const get = paramGetter(await searchParams);
  const view: TicketCodeView = get("toon") === "goedgekeurd" ? "approved" : "open";
  const requestedPage = Math.max(1, Math.floor(Number(get("pagina")) || 1));
  const [list, codes] = await Promise.all([listTicketCodeReview(view, requestedPage), listAccountingCodes()]);

  const own: Record<TicketCodeErrorCode, string> = nl
    ? { CODE_CHANGED: "De code van die verkoop veranderde sinds de pagina laadde. Er is niets veranderd; ververs de pagina en kijk opnieuw." }
    : { CODE_CHANGED: "The code of that sale changed since the page loaded. Nothing was changed; refresh the page and look again." };
  // Dezelfde codes als in Transacties, maar daar gaat de melding over
  // transacties en over "telt niet mee", wat hier geen keuze is.
  const overrides = nl
    ? {
        CODE_REQUIRED: "Kies een boekhoudcode om goed te keuren.",
        NOTHING_SELECTED: "Vink eerst een of meer ticketverkopen aan.",
        NOT_FOUND: "Die ticketverkoop bestaat niet meer; ververs de pagina.",
      }
    : {
        CODE_REQUIRED: "Choose an accounting code to approve.",
        NOTHING_SELECTED: "Tick one or more ticket sales first.",
        NOT_FOUND: "That ticket sale no longer exists; refresh the page.",
      };
  const errorMessages = { ...incomeErrorMessages(locale), ...overrides, ...own };

  // Met het jaar erbij: in de lijst staat ook de historiek van voor de goedkeuring.
  const shortDate = (value: Date, withWeekday = false) =>
    value.toLocaleDateString(nl ? "nl-BE" : "en-GB", {
      ...(withWeekday ? { weekday: "short" as const } : {}),
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Europe/Brussels",
    });
  const orders = (count: number) =>
    nl ? `${count} ${count === 1 ? "bestelling" : "bestellingen"}` : `${count} ${count === 1 ? "order" : "orders"}`;
  const payments = (count: number) =>
    nl ? `${count} ${count === 1 ? "betaling" : "betalingen"}` : `${count} ${count === 1 ? "payment" : "payments"}`;
  const codeLabel = (line: { code: string | null; name: string | null }) =>
    line.code ? `${line.code} ${line.name ?? ""}`.trim() : nl ? "zonder code" : "without a code";

  const item = (row: TicketCodeRow): TicketCodeItem => {
    const title = (nl ? row.titleNl : row.titleEn || row.titleNl) || row.titleNl;
    const label = nl ? row.labelNl : row.labelEn || row.labelNl;
    const approvalNote =
      row.state === "approved"
        ? `${nl ? "Goedgekeurd" : "Approved"}${row.approvedBy ? ` ${nl ? "door" : "by"} ${row.approvedBy}` : ""}${row.approvedAt ? `, ${shortDate(row.approvedAt)}` : ""}`
        : null;
    return {
      id: row.id,
      title: label ? `${title} (${label})` : title,
      href: canOpenTickets ? `${base}/admin/tickets/${row.id}/instellingen` : null,
      meta: [nl ? row.post.nl : row.post.en, statusLabel(row.status, locale), shortDate(row.startsAt, true)].join(" · "),
      created: `${nl ? "Aangemaakt" : "Created"}${row.createdBy ? ` ${nl ? "door" : "by"} ${row.createdBy}` : ""}, ${shortDate(row.createdAt)}`,
      state: row.state,
      codeId: row.code?.id ?? null,
      code: row.code?.code ?? null,
      codeName: row.code?.name ?? null,
      approvalNote,
      approvedBefore: row.state === "changed" && row.approvedCode ? `${row.approvedCode.code} ${row.approvedCode.name}` : null,
      soldCount: row.orders.total,
      pendingCount: row.pending,
      soldLabel: row.orders.total === 0 ? (nl ? "nog niets" : "nothing yet") : orders(row.orders.total),
      soldOther: row.orders.lines
        .filter((line) => !line.current)
        .map((line) => (line.code ? `${line.count} ${nl ? "onder" : "under"} ${codeLabel(line)}` : `${line.count} ${codeLabel(line)}`)),
      toCorrect: row.toCorrect.map((line) =>
        line.code
          ? `${payments(line.count)} ${nl ? "nog onder" : "still under"} ${codeLabel(line)}`
          : `${payments(line.count)} ${nl ? "nog zonder code" : "still without a code"}`,
      ),
      transactionsHref: row.orders.total > 0 ? `${base}/admin/inkomsten/transacties?ticketverkoop=${encodeURIComponent(row.id)}` : null,
    };
  };

  const viewHref = (target: TicketCodeView, page = 1) => {
    const query = new URLSearchParams();
    if (target === "approved") query.set("toon", "goedgekeurd");
    if (page > 1) query.set("pagina", String(page));
    const search = query.toString();
    return `${base}/admin/inkomsten/ticketverkopen${search ? `?${search}` : ""}`;
  };
  const total = list.counts[view];
  const first = (list.page - 1) * TICKET_CODE_PAGE + 1;
  const last = Math.min(list.page * TICKET_CODE_PAGE, total);
  const views: Array<{ view: TicketCodeView; label: string }> = [
    { view: "open", label: `${nl ? "Na te kijken" : "To review"} (${list.counts.open})` },
    { view: "approved", label: `${nl ? "Goedgekeurd" : "Approved"} (${list.counts.approved})` },
  ];

  return (
    <div className="space-y-5">
      {/* Geen eigen kop: die herhaalde enkel de naam van het tabblad. De "i"
          naast de zin en niet erin: de uitleg heeft zelf alinea's. */}
      <div className="flex max-w-3xl items-start gap-1">
        <p className="text-sm text-vtk-muted">
          {nl
            ? "De boekhoudcode die elke ticketverkoop bij het aanmaken kreeg. Keur ze goed, of kies een betere."
            : "The accounting code each ticket sale got when it was made. Approve it, or choose a better one."}
        </p>
        <InfoTip label={nl ? "Hoe goedkeuren werkt" : "How approving works"}>
          <p>
            {nl
              ? "Een bestelling neemt de code van de verkoop over op het moment van bestellen, en die staat in haar betaalinfo bij Mollie of Bancontact. Kies je hier een andere code, dan geldt die voor bestellingen vanaf nu; wat al verkocht is, blijft onder de oude code. Verbeter die betalingen in Transacties: elke rij met iets verkocht linkt naar haar betalingen."
              : "An order copies the sale's code when it is placed, and that code is in its payment details at Mollie or Bancontact. If you choose another code here, it applies to orders from now on; what has been sold stays under the old code. Correct those payments in Transactions: every row with sales links to its payments."}
          </p>
          <p>
            {nl
              ? "Onder Online betaald staat wat langs Mollie of Bancontact betaald is; gratis tickets en tickets met de hand gingen niet langs een provider. In het oranje: betalingen die in Transacties nog onder een andere code staan dan de verkoop nu heeft. Dat valt weg zodra je ze daar verbetert, of met de hand een code kiest. Een betaling in een afgesloten periode telt niet meer mee, en een export die nog niet opgeladen is, ook nog niet."
              : "Paid online shows what was paid through Mollie or Bancontact; free tickets and tickets added by hand did not go through a provider. In orange: payments that are still under another code in Transactions than the sale has now. That goes away once you correct them there, or choose a code by hand. A payment in a closed period no longer counts, and neither does an export that has not been uploaded yet."}
          </p>
          <p>
            {nl
              ? "Kiest de post later een andere code, dan staat de verkoop hier weer, met de code die je eerder goedkeurde. Een code die jij hier kiest, is meteen goedgekeurd."
              : "If the post later chooses another code, the sale comes back here, with the code you approved before. A code you choose here is approved at once."}
          </p>
          <p>
            {nl
              ? "Ook concepten staan hier, zodat je de code ziet voor de eerste bestelling. Verkopen van voor er een goedkeuring bestond, staan hier ook, tot je ze goedkeurt; vink er gerust een hele pagina tegelijk aan."
              : "Drafts are listed too, so you see the code before the first order. Sales from before approval existed are listed as well, until you approve them; feel free to tick a whole page at once."}
          </p>
          <p>
            {nl
              ? "Bovenaan staat wat aandacht vraagt: een code die veranderde nadat je ze goedkeurde, en een verkoop die loopt zonder code. Daarna de rest, nieuwste verkoop eerst."
              : "At the top is what needs attention: a code that changed after you approved it, and a sale that runs without a code. Then the rest, newest sale first."}
          </p>
        </InfoTip>
      </div>

      <nav aria-label={nl ? "Welke verkopen" : "Which sales"} className="flex flex-wrap gap-2 text-sm">
        {views.map((option) => (
          <Link
            key={option.view}
            href={viewHref(option.view)}
            aria-current={option.view === view ? "page" : undefined}
            className={`rounded-full border px-3 py-1 ${
              option.view === view ? "border-vtk-ink font-semibold text-vtk-ink" : "border-vtk-blue/15 text-vtk-navy hover:bg-vtk-blue-soft/60"
            }`}
          >
            {option.label}
          </Link>
        ))}
      </nav>

      <section className="rounded-2xl border border-vtk-blue/12 bg-white p-5">
        {total === 0 ? (
          <p className="text-sm text-vtk-muted">
            {view === "open"
              ? nl
                ? "Niets meer na te kijken: elke ticketverkoop heeft een goedgekeurde code."
                : "Nothing left to review: every ticket sale has an approved code."
              : nl
                ? "Nog niets goedgekeurd."
                : "Nothing approved yet."}
          </p>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
              <p className="text-vtk-muted">
                {view === "open"
                  ? nl
                    ? "Eerst wat na de goedkeuring veranderde of geen code heeft, dan nieuwste verkoop eerst."
                    : "First what changed after approval or has no code, then newest sale first."
                  : nl
                    ? "Laatst goedgekeurd eerst."
                    : "Most recently approved first."}
              </p>
              {list.pages > 1 ? (
                <nav className="flex items-center gap-3" aria-label={nl ? "Pagina's" : "Pages"}>
                  <span className="text-vtk-muted tabular-nums">
                    {nl ? `${first} tot ${last} van ${total}` : `${first} to ${last} of ${total}`}
                  </span>
                  {list.page > 1 ? (
                    <Link href={viewHref(view, list.page - 1)} className="text-vtk-navy underline">
                      {nl ? "Vorige" : "Previous"}
                    </Link>
                  ) : null}
                  {list.page < list.pages ? (
                    <Link href={viewHref(view, list.page + 1)} className="text-vtk-navy underline">
                      {nl ? "Volgende" : "Next"}
                    </Link>
                  ) : null}
                </nav>
              ) : null}
            </div>
            <TicketCodeTable
              key={`${view}|${list.page}`}
              items={list.rows.map(item)}
              codes={codes}
              view={view}
              locale={locale}
              approveAction={approveTicketCodeAction}
              bulkAction={approveTicketCodesAction}
              withdrawAction={withdrawTicketCodeApprovalAction}
              errorMessages={errorMessages}
            />
          </>
        )}
      </section>
    </div>
  );
}
