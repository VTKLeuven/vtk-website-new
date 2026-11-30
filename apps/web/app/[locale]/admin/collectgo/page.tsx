import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import { Card } from "@vtk/ui";
import Link from "@/components/ui/Link";
import { hasLocale } from "@/lib/locale";
import { collectGoPageAccess, canTouchOrder, eventChoices, groupChoices } from "@/lib/collectgo/access";
import { formatCents, formatReceiptDate, listOrders } from "@/lib/collectgo/overview";
import { deleteCollectGoOrderAction, saveCollectGoOrderAction } from "@/app/actions/collectgo";
import { DeleteIconButton } from "@/components/ui/DeleteIconButton";
import { IconLink } from "@/components/ui/IconButton";
import { DownloadIcon, PencilIcon } from "@/components/ui/icons";
import { OrderForm } from "./OrderForm";
import { collectGoErrorMessages } from "./messages";

/**
 * Bestellingen: elke post meldt hier het ordernummer van haar Collect&Go-
 * bestelling, met het evenement of waarvoor het was. Het kasticket dat de site
 * uit Xtra haalt, hangt er vanzelf aan zodra het nummer overeenkomt.
 */
export default async function CollectGoOrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ bewerk?: string }>;
}) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";
  const base = `${nl ? "" : "/en"}/admin/collectgo`;
  const access = await collectGoPageAccess(`${nl ? "" : "/en"}/inloggen?next=${base}`);
  if (!access.canOrder) {
    return (
      <p className="text-sm text-vtk-muted">
        {nl
          ? "Een Collect&Go-bestelling meld je voor een post, werkgroep of jaarwerking waar je dit werkingsjaar in zit."
          : "You register a Collect&Go order for a post, working group or yearly event you belong to this working year."}
      </p>
    );
  }

  const { bewerk } = await searchParams;
  const orders = await listOrders(access, locale);
  const editing = bewerk ? orders.find((order) => order.id === bewerk && canTouchOrder(access, order)) : undefined;
  const [groups, events] = await Promise.all([
    groupChoices(access, locale, editing?.groupId),
    eventChoices(locale, editing?.eventId),
  ]);
  const errorMessages = collectGoErrorMessages(locale);
  const firstOwn = groups.find((group) => group.own)?.id ?? "";

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <h2 className="text-lg font-semibold">
          {editing ? (nl ? `Bestelling ${editing.orderNumber} wijzigen` : `Edit order ${editing.orderNumber}`) : nl ? "Bestelling melden" : "Register an order"}
        </h2>
        <p className="mb-4 mt-1 max-w-3xl text-sm text-vtk-muted">
          {nl
            ? "Bestelde je bij Collect&Go voor je post? Zet het ordernummer hier zodra je besteld hebt. Beheer weet dan bij welke post en welk evenement de factuur hoort, zonder dat je het nummer nog moet doorsturen."
            : "Did you order at Collect&Go for your post? Enter the order number here once you have ordered. Administration then knows which post and event the invoice belongs to, without you having to forward the number."}
        </p>
        <OrderForm
          key={editing?.id ?? "new"}
          locale={locale}
          action={saveCollectGoOrderAction}
          groups={groups}
          events={events}
          errorMessages={errorMessages}
          returnTo={editing ? base : undefined}
          submitLabel={editing ? (nl ? "Wijziging opslaan" : "Save changes") : nl ? "Bestelling melden" : "Register order"}
          values={{
            id: editing?.id ?? "",
            orderNumber: editing?.orderNumber ?? "",
            groupId: editing?.groupId ?? firstOwn,
            calendarEventId: editing?.eventId ?? "",
            description: editing?.description ?? "",
          }}
        />
        {editing ? (
          <p className="mt-3 text-sm">
            <Link href={base} className="underline">
              {nl ? "Annuleren" : "Cancel"}
            </Link>
          </p>
        ) : null}
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">
          {access.canManage ? (nl ? "Alle gemelde bestellingen" : "All registered orders") : nl ? "Bestellingen van je posten" : "Orders of your posts"}
        </h2>
        {orders.length === 0 ? (
          <p className="text-sm text-vtk-muted">{nl ? "Nog geen bestellingen gemeld." : "No orders registered yet."}</p>
        ) : (
          <div className="ticket-admin-table-wrap">
            <table className="ticket-admin-table vtk-collectgo-table" data-compact>
              <thead>
                <tr>
                  <th>{nl ? "Ordernummer" : "Order number"}</th>
                  <th>{nl ? "Post" : "Post"}</th>
                  <th>{nl ? "Waarvoor" : "For"}</th>
                  <th>{nl ? "Kasticket" : "Receipt"}</th>
                  <th>
                    <span className="sr-only">{nl ? "Acties" : "Actions"}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td className="tabular-nums font-medium" data-label={nl ? "Ordernummer" : "Order number"}>{order.orderNumber}</td>
                    <td data-label={nl ? "Post" : "Post"}>{order.postLabel}</td>
                    <td data-wrap="true" data-wide data-label={nl ? "Waarvoor" : "For"}>
                      {order.eventTitle ?? order.description}
                      {order.eventTitle && order.description ? <span className="block text-xs text-vtk-muted">{order.description}</span> : null}
                      {order.createdByName ? (
                        <span className="block text-xs text-vtk-muted">
                          {nl ? "gemeld door" : "registered by"} {order.createdByName}
                        </span>
                      ) : null}
                    </td>
                    <td data-label={nl ? "Kasticket" : "Receipt"}>
                      {order.receipt ? (
                        <>
                          <span className="tabular-nums">{formatCents(order.receipt.totalCents, locale)}</span>
                          <span className="block text-xs text-vtk-muted">{formatReceiptDate(order.receipt.receiptDate, locale)}</span>
                        </>
                      ) : (
                        <span className="text-vtk-muted">{nl ? "Nog niet binnen" : "Not in yet"}</span>
                      )}
                    </td>
                    <td data-row-action data-wide>
                      <div className="flex justify-end gap-1">
                        {order.receipt ? (
                          <IconLink
                            href={`/api/admin/collectgo/kastickets/${order.receipt.id}`}
                            target="_blank"
                            prefetch={false}
                            label={nl ? "Kasticket openen" : "Open receipt"}
                            srLabel={nl ? `Kasticket openen: ${order.orderNumber}` : `Open receipt: ${order.orderNumber}`}
                          >
                            <DownloadIcon />
                          </IconLink>
                        ) : null}
                        {canTouchOrder(access, order) ? (
                          <>
                            <IconLink
                              href={`${base}?bewerk=${order.id}`}
                              label={nl ? "Wijzigen" : "Edit"}
                              srLabel={nl ? `Wijzigen: ${order.orderNumber}` : `Edit: ${order.orderNumber}`}
                            >
                              <PencilIcon />
                            </IconLink>
                            <DeleteIconButton
                              action={deleteCollectGoOrderAction}
                              fields={{ id: order.id }}
                              label={nl ? "Verwijderen" : "Delete"}
                              srLabel={nl ? `Verwijderen: ${order.orderNumber}` : `Delete: ${order.orderNumber}`}
                              title={nl ? `Bestelling ${order.orderNumber} verwijderen?` : `Delete order ${order.orderNumber}?`}
                              description={
                                nl
                                  ? `De melding verdwijnt: Beheer ziet dan niet meer dat deze bestelling bij ${order.postLabel} hoort.${order.receipt ? " Het kasticket zelf blijft bewaard, maar staat weer bij de niet-gekoppelde." : ""}`
                                  : `The registration disappears: Administration no longer sees that this order belongs to ${order.postLabel}.${order.receipt ? " The receipt itself is kept, but goes back to the unlinked ones." : ""}`
                              }
                              confirmLabel={nl ? "Verwijderen" : "Delete"}
                              cancelLabel={nl ? "Annuleren" : "Cancel"}
                              successMessage={nl ? "Bestelling verwijderd" : "Order deleted"}
                              errorMessages={errorMessages}
                            />
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
