import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import { Card, Input, Label } from "@vtk/ui";
import Link from "@/components/ui/Link";
import { SaveForm } from "@/components/ui/SaveForm";
import { hasLocale } from "@/lib/locale";
import { collectGoPageAccess, eventChoices, groupChoices } from "@/lib/collectgo/access";
import { formatCents, formatReceiptDate, formatTime, getReceipt } from "@/lib/collectgo/overview";
import { saveCollectGoOrderAction, setReceiptOrderNumberAction } from "@/app/actions/collectgo";
import { OrderForm } from "../../OrderForm";
import { collectGoErrorMessages } from "../../messages";

/** Eén kasticket: wat erop staat, de PDF, en het koppelen aan een post. */
export default async function CollectGoReceiptPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale: localeParam, id } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";
  const base = `${nl ? "" : "/en"}/admin/collectgo`;
  const access = await collectGoPageAccess(`${nl ? "" : "/en"}/inloggen?next=${base}/kastickets/${id}`);
  if (!access.canManage) {
    return <p className="text-sm text-vtk-muted">{nl ? "Enkel voor Beheer." : "Administration only."}</p>;
  }
  const receipt = await getReceipt(id, locale);
  if (!receipt) notFound();
  const [groups, events] = await Promise.all([groupChoices(access, locale), eventChoices(locale)]);
  const errorMessages = collectGoErrorMessages(locale);
  const pdfUrl = `/api/admin/collectgo/kastickets/${receipt.id}`;

  const facts: Array<[string, React.ReactNode]> = [
    [nl ? "Datum" : "Date", `${formatReceiptDate(receipt.receiptDate, locale)}${receipt.purchasedAt ? `, ${formatTime(receipt.purchasedAt, locale)}` : ""}`],
    [nl ? "Winkel" : "Store", receipt.storeName],
    [nl ? "Bedrag" : "Amount", formatCents(receipt.totalCents, locale)],
    [nl ? "Ordernummer" : "Order number", receipt.orderNumber ?? (nl ? "Niet gevonden op de PDF" : "Not found on the PDF")],
    [nl ? "Kasticketnummer" : "Receipt number", receipt.ticketNumber ?? "–"],
    [nl ? "Bestand" : "File", <a key="pdf" href={pdfUrl} target="_blank" rel="noreferrer" className="underline">{receipt.pdfName}</a>],
  ];

  return (
    <div className="space-y-5">
      <p className="text-sm">
        <Link href={`${base}/kastickets`} className="underline">
          {nl ? "Terug naar de kastickets" : "Back to the receipts"}
        </Link>
      </p>

      <Card className="p-5">
        <h2 className="text-lg font-semibold">
          {nl ? "Kasticket" : "Receipt"} {receipt.ticketNumber ?? receipt.xtraId}
        </h2>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[11rem_1fr]">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-vtk-muted">{label}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {receipt.parseError ? <p className="mt-3 text-sm text-vtk-muted">{receipt.parseError}</p> : null}
      </Card>

      <Card className="p-5">
        <h2 className="text-lg font-semibold">{nl ? "Post en doel" : "Post and purpose"}</h2>
        {receipt.order ? (
          <div className="mt-2 space-y-1 text-sm">
            <p>
              <strong className="font-medium">{receipt.order.postLabel}</strong>
              {receipt.order.eventTitle ? ` · ${receipt.order.eventTitle}` : ""}
            </p>
            {receipt.order.description ? <p className="text-vtk-muted">{receipt.order.description}</p> : null}
            <p className="text-vtk-muted">
              {receipt.order.createdByName
                ? nl
                  ? `Gemeld door ${receipt.order.createdByName}.`
                  : `Registered by ${receipt.order.createdByName}.`
                : null}{" "}
              <Link href={`${base}?bewerk=${receipt.order.id}`} className="underline">
                {nl ? "Bestelling wijzigen" : "Edit order"}
              </Link>
            </p>
          </div>
        ) : receipt.orderNumber ? (
          <>
            <p className="mb-4 mt-1 max-w-3xl text-sm text-vtk-muted">
              {nl
                ? "Niemand meldde dit ordernummer. Weet je voor welke post het was, koppel het dan hier; het telt dan als een gemelde bestelling."
                : "Nobody registered this order number. If you know which post it was for, link it here; it then counts as a registered order."}
            </p>
            <OrderForm
              locale={locale}
              action={saveCollectGoOrderAction}
              groups={groups}
              events={events}
              errorMessages={errorMessages}
              lockedOrderNumber={receipt.orderNumber}
              submitLabel={nl ? "Koppelen" : "Link"}
              values={{ id: "", orderNumber: receipt.orderNumber, groupId: "", calendarEventId: "", description: "" }}
            />
          </>
        ) : (
          <p className="mt-1 text-sm text-vtk-muted">
            {nl
              ? "Zonder ordernummer kan dit kasticket aan geen bestelling hangen. Vul het hieronder in als je het kent."
              : "Without an order number this receipt cannot match an order. Fill it in below if you know it."}
          </p>
        )}
      </Card>

      <Card className="p-5">
        <h2 className="text-lg font-semibold">{nl ? "Ordernummer verbeteren" : "Correct the order number"}</h2>
        <p className="mb-4 mt-1 max-w-3xl text-sm text-vtk-muted">
          {nl
            ? "Enkel nodig als de site het nummer niet of verkeerd van de PDF las. Wat je hier zet, laat de synchronisatie staan."
            : "Only needed when the site could not read the number from the PDF, or read it wrong. The sync leaves what you set here alone."}
        </p>
        <SaveForm
          action={setReceiptOrderNumberAction}
          className="flex flex-wrap items-end gap-3"
          submitLabel={nl ? "Opslaan" : "Save"}
          savingLabel={nl ? "Bezig met opslaan..." : "Saving..."}
          savedMessage={nl ? "Ordernummer opgeslagen" : "Order number saved"}
          fallbackErrorMessage={nl ? "Het ordernummer kon niet opgeslagen worden." : "The order number could not be saved."}
          errorMessages={errorMessages}
          disableAutoTranslate
        >
          <input type="hidden" name="id" value={receipt.id} />
          <div>
            <Label htmlFor="cg-fix-number">{nl ? "Ordernummer" : "Order number"}</Label>
            <Input id="cg-fix-number" name="orderNumber" inputMode="numeric" autoComplete="off" defaultValue={receipt.orderNumber ?? ""} className="w-44" />
          </div>
        </SaveForm>
      </Card>
    </div>
  );
}
