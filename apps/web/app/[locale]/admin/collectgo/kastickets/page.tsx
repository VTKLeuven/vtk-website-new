import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import Link from "@/components/ui/Link";
import { LinkedRow } from "@/components/ui/LinkedRow";
import { IconLink } from "@/components/ui/IconButton";
import { DownloadIcon } from "@/components/ui/icons";
import { hasLocale } from "@/lib/locale";
import { collectGoPageAccess } from "@/lib/collectgo/access";
import { getConnectionState } from "@/lib/collectgo/connection";
import { formatCents, formatReceiptDate, formatTime, listReceipts, type ReceiptFilter } from "@/lib/collectgo/overview";

const FILTERS: ReceiptFilter[] = ["open", "linked", "noNumber", "all"];

/**
 * Kastickets (Beheer): alles wat de site uit Xtra haalde, met per kasticket de
 * post en het evenement uit de gemelde bestelling. Standaard eerst wat nog aan
 * niemand hangt: dat is het werk.
 */
export default async function CollectGoReceiptsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ toon?: string }>;
}) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";
  const base = `${nl ? "" : "/en"}/admin/collectgo`;
  const access = await collectGoPageAccess(`${nl ? "" : "/en"}/inloggen?next=${base}/kastickets`);
  if (!access.canManage) {
    return <p className="text-sm text-vtk-muted">{nl ? "Enkel voor Beheer (recht 'Collect&Go-kastickets beheren')." : "Administration only."}</p>;
  }

  const { toon } = await searchParams;
  const filter: ReceiptFilter = FILTERS.includes(toon as ReceiptFilter) ? (toon as ReceiptFilter) : "open";
  const [{ rows, counts }, connection] = await Promise.all([listReceipts(filter, locale), getConnectionState()]);
  const labels: Record<ReceiptFilter, string> = nl
    ? { open: "Niet gekoppeld", linked: "Gekoppeld", noNumber: "Zonder ordernummer", all: "Alle" }
    : { open: "Not linked", linked: "Linked", noNumber: "Without order number", all: "All" };
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm ${
      active ? "border-vtk-ink bg-vtk-ink text-vtk-surface" : "border-vtk-blue/15 text-vtk-ink hover:bg-vtk-blue-soft/60"
    }`;

  return (
    <div className="space-y-5">
      {connection.status !== "CONNECTED" ? (
        <p className="rounded-2xl border border-vtk-blue/15 bg-vtk-surface p-4 text-sm" style={{ boxShadow: "inset 3px 0 0 var(--yellow)" }}>
          {connection.status === "NOT_CONNECTED"
            ? nl
              ? "De site is nog niet verbonden met Xtra, dus er komen geen kastickets binnen. "
              : "The site is not connected to Xtra yet, so no receipts come in. "
            : nl
              ? "De verbinding met Xtra vraagt een aanmelding; tot dan komen er geen nieuwe kastickets binnen. "
              : "The Xtra connection needs a sign-in; until then no new receipts come in. "}
          <Link href={`${base}/verbinding`} className="font-medium underline">
            {nl ? "Naar Verbinding" : "Go to Connection"}
          </Link>
        </p>
      ) : null}

      <nav className="flex flex-wrap gap-2" aria-label={nl ? "Welke kastickets" : "Which receipts"}>
        {FILTERS.map((key) => (
          <Link key={key} href={`${base}/kastickets${key === "open" ? "" : `?toon=${key}`}`} aria-current={filter === key ? "page" : undefined} className={chip(filter === key)}>
            {labels[key]} <span className="tabular-nums opacity-70">{counts[key]}</span>
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="text-sm text-vtk-muted">
          {filter === "open"
            ? nl
              ? "Elk kasticket hangt aan een gemelde bestelling."
              : "Every receipt belongs to a registered order."
            : nl
              ? "Geen kastickets in deze lijst."
              : "No receipts in this list."}
        </p>
      ) : (
        <div className="ticket-admin-table-wrap">
          <table className="ticket-admin-table vtk-collectgo-table" data-compact>
            <thead>
              <tr>
                <th>{nl ? "Datum" : "Date"}</th>
                <th>{nl ? "Bedrag" : "Amount"}</th>
                <th>{nl ? "Ordernummer" : "Order number"}</th>
                <th>{nl ? "Post en doel" : "Post and purpose"}</th>
                <th>
                  <span className="sr-only">{nl ? "Acties" : "Actions"}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const href = `${base}/kastickets/${row.id}`;
                return (
                  <LinkedRow key={row.id} href={href}>
                    <td data-wrap="true" data-wide>
                      <Link href={href} className="font-medium text-vtk-ink">
                        {formatReceiptDate(row.receiptDate, locale)}
                      </Link>
                      <span className="block text-xs text-vtk-muted">
                        {row.purchasedAt ? `${formatTime(row.purchasedAt, locale)} · ` : ""}
                        {row.storeName}
                      </span>
                    </td>
                    <td className="tabular-nums" data-label={nl ? "Bedrag" : "Amount"}>
                      {formatCents(row.totalCents, locale)}
                    </td>
                    <td className="tabular-nums" data-label={nl ? "Ordernummer" : "Order number"}>
                      {row.orderNumber ?? <span className="text-vtk-muted">{nl ? "Niet gevonden" : "Not found"}</span>}
                      {row.ticketNumber ? (
                        <span className="block text-xs text-vtk-muted">
                          {nl ? "kasticket" : "receipt"} {row.ticketNumber}
                        </span>
                      ) : null}
                    </td>
                    <td data-wrap="true" data-wide data-label={nl ? "Post en doel" : "Post and purpose"}>
                      {row.order ? (
                        <>
                          <strong className="font-medium">{row.order.postLabel}</strong>
                          <span className="block text-xs text-vtk-muted">{row.order.eventTitle ?? row.order.description}</span>
                        </>
                      ) : (
                        <span className="text-vtk-muted">{nl ? "Niet gekoppeld" : "Not linked"}</span>
                      )}
                    </td>
                    <td data-row-action data-wide>
                      <div className="flex justify-end">
                        <IconLink
                          href={`/api/admin/collectgo/kastickets/${row.id}`}
                          target="_blank"
                          prefetch={false}
                          label={nl ? "Kasticket openen" : "Open receipt"}
                          srLabel={nl ? `Kasticket openen: ${row.pdfName}` : `Open receipt: ${row.pdfName}`}
                        >
                          <DownloadIcon />
                        </IconLink>
                      </div>
                    </td>
                  </LinkedRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
