import Link from "@/components/ui/Link";
import { notFound } from "next/navigation";
import { prisma } from "@vtk/db";
import type { Locale } from "@vtk/i18n";
import { DeleteButton } from "@/components/ui/DeleteIconButton";
import { hasLocale } from "@/lib/locale";
import { formatBookYear } from "@/lib/bookYear";
import { formatEuro, formatSpentOn, formatSubmittedOn, toDateInputValue } from "@/lib/rekeningen/expenses";
import { amountInputValue } from "@/lib/kassas/kassa";
import { brusselsToday, cashRegisterAccess } from "@/lib/kassas/server";
import { listAccountingCodes } from "@/lib/accounting/server";
import { cashBookKindLabel, cashBookStart, cashEffectCents, countsFrom, invoiceFileName } from "@/lib/kassas/cashBook";
import { getCashBookConfig } from "@/lib/kassas/cashBookServer";
import { deleteCashBookEntryAction, saveCashBookEntryAction } from "@/app/actions/cashBook";
import { CashBookForm } from "../CashBookForm";
import { cashBookErrorMessages } from "../messages";

/** Eén regel uit het kasboek van Beheer, om aan te passen of te verwijderen. */
export default async function KasboekRegel({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale: localeParam, id } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";
  const base = nl ? "" : "/en";

  const access = await cashRegisterAccess(`${base}/inloggen?next=${base}/admin/kassas/kasboek/${id}`);
  if (!access.canManage) notFound();
  const [entry, codes, config] = await Promise.all([
    prisma.cashBookEntry.findUnique({
      where: { id },
      include: { createdBy: { select: { name: true } } },
    }),
    listAccountingCodes(),
    getCashBookConfig(),
  ]);
  if (!entry) notFound();

  const listHref = `${base}/admin/kassas/kasboek?jaar=${entry.bookYear}`;
  const kind = cashBookKindLabel(entry.kind, nl);
  const invoiceUrl = `/api/admin/kassas/kasboek/${entry.id}/factuur`;
  // Bij een ontvangst hangt er een bewijs aan, geen factuur: zelfde kolommen.
  const proof = entry.kind === "RECEIPT";
  const fileWord = proof ? (nl ? "bewijs" : "proof") : nl ? "factuur" : "invoice";
  // Wat verwijderen met het saldo doet: elke latere regel verschuift, ook in
  // een maand die al naar de boekhouders ging. Een regel van voor de startdag
  // telt nergens mee.
  const amount = formatEuro(entry.amountCents, locale);
  const inBalance = countsFrom(entry, cashBookStart(config));
  const lower = cashEffectCents(entry) > 0;
  // Enkel een regel met een factuur of bewijs heeft een stuknummer.
  const piece = entry.pieceNumber;
  const deleteText = nl
    ? [
        `${kind} van ${amount} op ${formatSpentOn(entry.date, locale)} ("${entry.description}")${piece === null ? "" : `, stuk ${piece},`} verdwijnt uit het kasboek${entry.invoiceKey ? `, samen met ${proof ? "het bewijs" : "de factuur"}` : ""}.`,
        inBalance
          ? `Het saldo (Totaal Kas) van elke latere regel wordt ${amount} ${lower ? "lager" : "hoger"}, ook in een maand die al naar de boekhouders ging; een Excel die al vertrok, toont nog het oude saldo.`
          : "Ze ligt voor de startdag van het kasboek en telt in geen enkel saldo mee.",
        piece === null ? null : `Stuk ${piece} wordt niet opnieuw gebruikt; de andere regels houden hun nummer.`,
      ]
        .filter(Boolean)
        .join(" ")
    : [
        `${kind} of ${amount} on ${formatSpentOn(entry.date, locale)} ("${entry.description}")${piece === null ? "" : `, piece ${piece},`} disappears from the cash book${entry.invoiceKey ? `, together with the ${fileWord}` : ""}.`,
        inBalance
          ? `The balance (Totaal Kas) of every later line becomes ${amount} ${lower ? "lower" : "higher"}, also in a month already sent to the accountants; an Excel that was already sent still shows the old balance.`
          : "It lies before the cash book's start date and counts in no balance.",
        piece === null ? null : `Piece ${piece} is not used again; the other lines keep their number.`,
      ]
        .filter(Boolean)
        .join(" ");
  const downloadName = invoiceFileName(entry);

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <Link href={listHref} className="text-sm text-vtk-muted underline underline-offset-4">
          {nl ? `Kasboek ${formatBookYear(entry.bookYear)}` : `Cash book ${formatBookYear(entry.bookYear)}`}
        </Link>
        <h2 className="text-lg font-semibold">
          {kind}: {entry.description}
        </h2>
        <p className="text-sm text-vtk-muted">
          {piece !== null && (
            <>
              {nl ? "Stuk" : "Piece"} {piece} ·{" "}
            </>
          )}
          {formatEuro(entry.amountCents, locale)} ·{" "}
          {formatSpentOn(entry.date, locale)} ·{" "}
          {nl ? "ingegeven" : "entered"} {formatSubmittedOn(entry.createdAt, locale)}
          {entry.createdBy ? ` ${nl ? "door" : "by"} ${entry.createdBy.name}` : ""}
        </p>
        {entry.invoiceKey && (
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <a href={invoiceUrl} target="_blank" rel="noopener" className="vtk-link">
              {nl ? `${proof ? "Bewijs" : "Factuur"} openen` : `Open ${fileWord}`}
            </a>
            {/* Met het STUK in de naam, zoals het naar de boekhouders gaat. */}
            <a href={`${invoiceUrl}?download=1`} download className="vtk-link">
              {nl ? `Downloaden als "${downloadName}"` : `Download as "${downloadName}"`}
            </a>
          </p>
        )}
      </header>

      <section className="rounded-2xl border border-vtk-blue/12 bg-white p-5">
        <h2 className="mb-4 text-base font-semibold text-vtk-ink">{nl ? "Aanpassen" : "Edit"}</h2>
        <CashBookForm
          locale={locale}
          action={saveCashBookEntryAction}
          codes={codes}
          maxDate={toDateInputValue(brusselsToday())}
          errorMessages={cashBookErrorMessages(locale)}
          kindEditable
          values={{
            id: entry.id,
            kind: entry.kind,
            date: toDateInputValue(entry.date),
            amount: amountInputValue(entry.amountCents),
            description: entry.description,
            note: entry.note ?? "",
            accountingCodeId: entry.accountingCodeId,
            invoice: entry.invoiceKey
              ? {
                  key: entry.invoiceKey,
                  name: entry.invoiceName ?? "factuur",
                  mime: entry.invoiceMime ?? "",
                  size: entry.invoiceSize ?? 0,
                  previewUrl: entry.invoiceMime?.startsWith("image/") ? invoiceUrl : "",
                }
              : undefined,
          }}
        />
      </section>

      <div>
        <DeleteButton
          action={deleteCashBookEntryAction}
          fields={{ id: entry.id, locale }}
          title={nl ? "Regel uit het kasboek verwijderen?" : "Delete this cash book line?"}
          description={deleteText}
          confirmLabel={nl ? "Verwijderen" : "Delete"}
          cancelLabel={nl ? "Annuleren" : "Cancel"}
          errorMessages={cashBookErrorMessages(locale)}
          errorFallback={nl ? "Verwijderen mislukt." : "Could not delete."}
        >
          {nl ? "Regel verwijderen" : "Delete line"}
        </DeleteButton>
      </div>
    </div>
  );
}
