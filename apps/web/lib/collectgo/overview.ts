import "server-only";

import { prisma } from "@vtk/db";
import { pick } from "@vtk/i18n";
import type { CollectGoAccess } from "./access";

/**
 * Kastickets en bestellingen naast elkaar. Ze horen samen op de waarde van het
 * ordernummer, niet via een vreemde sleutel: een post meldt een bestelling
 * dagen voor het kasticket bestaat, en soms pas weken erna. Wat er bij een
 * nummer hoort, zoekt dit bestand op.
 */

export type ReceiptFilter = "all" | "open" | "linked" | "noNumber";

export type OrderSummary = {
  id: string;
  orderNumber: string;
  groupId: string | null;
  postLabel: string;
  eventId: string | null;
  eventTitle: string | null;
  description: string | null;
  createdByName: string | null;
  createdById: string | null;
  createdAt: Date;
};

export type ReceiptRow = {
  id: string;
  xtraId: string;
  storeName: string;
  receiptDate: Date;
  purchasedAt: Date | null;
  totalCents: number;
  orderNumber: string | null;
  orderNumberManual: boolean;
  ticketNumber: string | null;
  pdfName: string;
  parseError: string | null;
  importedAt: Date;
  order: OrderSummary | null;
};

const ORDER_SELECT = {
  id: true,
  orderNumber: true,
  groupId: true,
  postLabel: true,
  description: true,
  createdAt: true,
  createdById: true,
  calendarEventId: true,
  calendarEvent: { select: { titleNl: true, titleEn: true } },
  createdBy: { select: { name: true } },
} as const;

type OrderRow = {
  id: string;
  orderNumber: string;
  groupId: string | null;
  postLabel: string;
  description: string | null;
  createdAt: Date;
  createdById: string | null;
  calendarEventId: string | null;
  calendarEvent: { titleNl: string; titleEn: string | null } | null;
  createdBy: { name: string } | null;
};

function summarize(order: OrderRow, locale: "nl" | "en"): OrderSummary {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    groupId: order.groupId,
    postLabel: order.postLabel,
    eventId: order.calendarEventId,
    eventTitle: order.calendarEvent ? pick(order.calendarEvent.titleNl, order.calendarEvent.titleEn, locale) : null,
    description: order.description,
    createdByName: order.createdBy?.name ?? null,
    createdById: order.createdById,
    createdAt: order.createdAt,
  };
}

/** Alle kastickets (Beheer), nieuwste eerst, met de bestelling die erbij hoort. */
export async function listReceipts(filter: ReceiptFilter, locale: "nl" | "en"): Promise<{ rows: ReceiptRow[]; counts: Record<ReceiptFilter, number> }> {
  const receipts = await prisma.collectGoReceipt.findMany({ orderBy: [{ receiptDate: "desc" }, { purchasedAt: "desc" }, { xtraId: "desc" }] });
  const numbers = receipts.map((receipt) => receipt.orderNumber).filter((value): value is string => Boolean(value));
  const orders = numbers.length
    ? await prisma.collectGoOrder.findMany({ where: { orderNumber: { in: numbers } }, select: ORDER_SELECT })
    : [];
  const byNumber = new Map(orders.map((order) => [order.orderNumber, summarize(order, locale)]));
  const all: ReceiptRow[] = receipts.map((receipt) => ({
    ...receipt,
    order: receipt.orderNumber ? (byNumber.get(receipt.orderNumber) ?? null) : null,
  }));
  const counts: Record<ReceiptFilter, number> = {
    all: all.length,
    open: all.filter((row) => !row.order).length,
    linked: all.filter((row) => row.order).length,
    noNumber: all.filter((row) => !row.orderNumber).length,
  };
  const rows =
    filter === "open"
      ? all.filter((row) => !row.order)
      : filter === "linked"
        ? all.filter((row) => row.order)
        : filter === "noNumber"
          ? all.filter((row) => !row.orderNumber)
          : all;
  return { rows, counts };
}

export async function getReceipt(id: string, locale: "nl" | "en"): Promise<ReceiptRow | null> {
  const receipt = await prisma.collectGoReceipt.findUnique({ where: { id } });
  if (!receipt) return null;
  const order = receipt.orderNumber
    ? await prisma.collectGoOrder.findUnique({ where: { orderNumber: receipt.orderNumber }, select: ORDER_SELECT })
    : null;
  return { ...receipt, order: order ? summarize(order, locale) : null };
}

export type OrderRowWithReceipt = OrderSummary & {
  receipt: { id: string; totalCents: number; receiptDate: Date; ticketNumber: string | null } | null;
};

/** De bestellingen die iemand ziet: van zijn eigen groepen en wat hij zelf meldde; Beheer ziet alles. */
export async function listOrders(access: CollectGoAccess, locale: "nl" | "en"): Promise<OrderRowWithReceipt[]> {
  const orders = await prisma.collectGoOrder.findMany({
    where: access.canManage
      ? undefined
      : { OR: [{ groupId: { in: access.groupIds } }, { createdById: access.session.user.id }] },
    orderBy: { createdAt: "desc" },
    select: ORDER_SELECT,
    take: 300,
  });
  const receipts = orders.length
    ? await prisma.collectGoReceipt.findMany({
        where: { orderNumber: { in: orders.map((order) => order.orderNumber) } },
        select: { id: true, orderNumber: true, totalCents: true, receiptDate: true, ticketNumber: true },
      })
    : [];
  const byNumber = new Map(receipts.map((receipt) => [receipt.orderNumber, receipt]));
  return orders.map((order) => {
    const receipt = byNumber.get(order.orderNumber);
    return {
      ...summarize(order, locale),
      receipt: receipt ? { id: receipt.id, totalCents: receipt.totalCents, receiptDate: receipt.receiptDate, ticketNumber: receipt.ticketNumber } : null,
    };
  });
}

export function formatCents(cents: number, locale: "nl" | "en"): string {
  return new Intl.NumberFormat(locale === "nl" ? "nl-BE" : "en-GB", { style: "currency", currency: "EUR" }).format(cents / 100);
}

/** `receiptDate` is een kalenderdag (00:00 UTC); toon ze zonder tijdzone te laten schuiven. */
export function formatReceiptDate(date: Date, locale: "nl" | "en"): string {
  return new Intl.DateTimeFormat(locale === "nl" ? "nl-BE" : "en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(date);
}

export function formatTime(date: Date, locale: "nl" | "en"): string {
  return new Intl.DateTimeFormat(locale === "nl" ? "nl-BE" : "en-GB", { timeZone: "Europe/Brussels", hour: "2-digit", minute: "2-digit" }).format(date);
}
