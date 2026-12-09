import "server-only";

import { cache } from "react";
import { prisma } from "@vtk/db";
import type { Prisma } from "@prisma/client";
import type { PaymentProviderName } from "@/lib/ticketing/config";
import {
  approvalDecision,
  needsCodeReview,
  orderCodeSummary,
  paymentsToCorrect,
  sortApproved,
  sortForReview,
  ticketCodeState,
  type ApprovalItem,
  type OrderCodeCount,
  type OrderCodeSummary,
  type TicketCodeState,
  type TicketEventStatusCode,
} from "./ticketCodes";
import { lockedMonthTest, listClosedPeriods } from "./server";
import { dateToMonth } from "./parse";

/**
 * De ticketverkopen in /admin/inkomsten/ticketverkopen: welke code elke
 * verkoop kreeg, en Beheer die ze goedkeurt of verbetert (Dopl WEBSITE-96).
 * Zie docs/inkomsten.md, "Ticketverkopen".
 */

/**
 * De providers waarbij de code in de betaalinfo meegaat. Een record en geen
 * lijst: komt er een provider bij, dan faalt de typecheck tot hij hier staat.
 * Niet `free` (een gratis bestelling) of `manual` (een ticket met de hand,
 * betaald buiten de site): daar ging geen code naar een provider, en er komt
 * niets van in Transacties. `mock` bestaat enkel lokaal.
 */
const ONLINE_PROVIDERS = Object.keys({
  mollie: true,
  bancontact: true,
  mock: true,
} satisfies Record<PaymentProviderName, true>);

/** Een geslaagde betaling bij Mollie of Bancontact. */
const ONLINE_PAYMENT = { status: "SUCCEEDED", provider: { in: ONLINE_PROVIDERS } } satisfies Prisma.TicketPaymentWhereInput;

/**
 * Online betaald: de kopie van de code ging mee naar Mollie of Bancontact.
 * Op de betaling en niet op de stand van de bestelling: wie te laat betaalt
 * (`recordPaymentNeedingRefund`), heeft een geslaagde betaling die apart staat
 * om terug te betalen, terwijl de bestelling verlopen, geannuleerd of mislukt
 * blijft. Dat geld kwam toch binnen onder de code van de bestelling, en staat
 * zo ook in Transacties.
 */
const SOLD_ONLINE = { payments: { some: ONLINE_PAYMENT } } satisfies Prisma.TicketOrderWhereInput;

/**
 * Wacht nog op betaling. Een gratis bestelling wacht ook soms even, maar is
 * nooit iets te betalen; een ticket met de hand is betaald voor het bewaard is.
 * Zonder geslaagde betaling: zo telt een bestelling nooit bij beide.
 */
const PENDING_ONLINE = {
  status: "PENDING_PAYMENT",
  totalCents: { gt: 0 },
  payments: { none: ONLINE_PAYMENT },
} satisfies Prisma.TicketOrderWhereInput;

/**
 * Wat een andere code niet meer raakt: het online verkochte, en wat nog op
 * betaling wacht. Een bestelling neemt de code over bij het bestellen, en een
 * betaling die later lukt (of opnieuw geprobeerd wordt) gebruikt die kopie.
 */
const KEEPS_CODE = { OR: [SOLD_ONLINE, PENDING_ONLINE] } satisfies Prisma.TicketOrderWhereInput;

export const TICKET_CODE_PAGE = 50;

/**
 * Elke verkoop met wat de stand bepaalt. Een paar honderd rijen van vijf
 * kolommen; de stand is een vergelijking van twee kolommen met NULL erbij, en
 * die staat zo op één plaats (`ticketCodeState`) in plaats van ook als SQL.
 *
 * Eén keer per request (`cache`): de layout telt voor het tabblad en de pagina
 * toont de lijst, en zonder argument delen ze dezelfde lezing.
 */
const eventCodeRows = cache(() =>
  prisma.ticketEvent.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: {
      id: true,
      status: true,
      accountingCodeId: true,
      accountingCodeApprovedId: true,
      accountingCodeApprovedAt: true,
      endsAt: true,
      createdAt: true,
    },
  }),
);

async function classifiedEvents(now: Date) {
  const rows = await eventCodeRows();
  return rows.map((row) => ({ ...row, state: ticketCodeState({ ...row, status: row.status as TicketEventStatusCode }, now) }));
}

/** Het getal bij het tabblad. */
export async function countTicketCodesToReview(now = new Date()): Promise<number> {
  return (await classifiedEvents(now)).filter((row) => needsCodeReview(row.state)).length;
}

export type TicketCodeView = "open" | "approved";

export type TicketCodeRow = {
  id: string;
  titleNl: string;
  titleEn: string | null;
  labelNl: string | null;
  labelEn: string | null;
  status: TicketEventStatusCode;
  state: TicketCodeState;
  startsAt: Date;
  createdAt: Date;
  post: { nl: string; en: string };
  createdBy: string | null;
  code: { id: string; code: string; name: string } | null;
  /** De code die Beheer goedkeurde, bij `approved` dezelfde als `code`, bij `changed` de vorige. */
  approvedCode: { code: string; name: string } | null;
  approvedAt: Date | null;
  approvedBy: string | null;
  /** Wat online betaald is (`SOLD_ONLINE`), per code zoals ze op de bestelling staat. */
  orders: OrderCodeSummary;
  /** Bestellingen die nog op betaling wachten; ook die houden hun code. */
  pending: number;
  /** Betalingen in Transacties die nog onder een andere code staan (`paymentsToCorrect`). */
  toCorrect: OrderCodeCount[];
};

export type TicketCodeList = {
  rows: TicketCodeRow[];
  counts: Record<TicketCodeView, number>;
  page: number;
  pages: number;
};

/**
 * Een pagina van "Na te kijken" (eerst wat aandacht vraagt, dan nieuwste
 * verkoop eerst: `sortForReview`) of van "Goedgekeurd" (laatst goedgekeurd eerst).
 */
export async function listTicketCodeReview(view: TicketCodeView, page: number, now = new Date()): Promise<TicketCodeList> {
  const events = await classifiedEvents(now);
  const open = sortForReview(events.filter((row) => needsCodeReview(row.state)));
  const approved = sortApproved(events.filter((row) => row.state === "approved"));
  const chosen = view === "open" ? open : approved;
  const pages = Math.max(1, Math.ceil(chosen.length / TICKET_CODE_PAGE));
  const current = Math.min(Math.max(1, page), pages);
  const slice = chosen.slice((current - 1) * TICKET_CODE_PAGE, current * TICKET_CODE_PAGE);
  const ids = slice.map((row) => row.id);
  const stateOf = new Map(slice.map((row) => [row.id, row.state]));

  const [details, orderGroups, pendingGroups] = await Promise.all([
    prisma.ticketEvent.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        titleNl: true,
        titleEn: true,
        labelNl: true,
        labelEn: true,
        status: true,
        startsAt: true,
        createdAt: true,
        ownerGroup: { select: { nameNl: true, nameEn: true } },
        createdBy: { select: { name: true } },
        accountingCode: { select: { id: true, code: true, name: true } },
        accountingCodeApproved: { select: { code: true, name: true } },
        accountingCodeApprovedAt: true,
        accountingCodeApprovedBy: { select: { name: true } },
      },
    }),
    ids.length
      ? prisma.ticketOrder.groupBy({
          by: ["eventId", "accountingCode", "accountingCodeName"],
          where: { eventId: { in: ids }, ...SOLD_ONLINE },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    ids.length
      ? prisma.ticketOrder.groupBy({
          by: ["eventId"],
          where: { eventId: { in: ids }, ...PENDING_ONLINE },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);
  const byId = new Map(details.map((row) => [row.id, row]));
  const pendingOf = new Map(pendingGroups.map((group) => [group.eventId, group._count._all]));
  const ordersOf = new Map(
    ids.map((id) => [
      id,
      orderCodeSummary(
        orderGroups
          .filter((group) => group.eventId === id)
          .map((group) => ({ code: group.accountingCode, name: group.accountingCodeName, count: group._count._all })),
        byId.get(id)?.accountingCode?.code ?? null,
      ),
    ]),
  );
  const toCorrect = await paymentsToCorrectFor(
    ids.flatMap((id) => {
      const code = byId.get(id)?.accountingCode?.code;
      // Enkel waar een bestelling een andere code kreeg, kan een betaling er een andere hebben.
      return code && (ordersOf.get(id)?.otherCount ?? 0) > 0 ? [{ id, code }] : [];
    }),
  );

  const rows = ids.flatMap((id): TicketCodeRow[] => {
    const event = byId.get(id);
    if (!event) return [];
    return [
      {
        id: event.id,
        titleNl: event.titleNl,
        titleEn: event.titleEn,
        labelNl: event.labelNl,
        labelEn: event.labelEn,
        status: event.status as TicketEventStatusCode,
        state: stateOf.get(id) ?? "none",
        startsAt: event.startsAt,
        createdAt: event.createdAt,
        post: { nl: event.ownerGroup.nameNl, en: event.ownerGroup.nameEn },
        createdBy: event.createdBy?.name ?? null,
        code: event.accountingCode,
        approvedCode: event.accountingCodeApproved,
        approvedAt: event.accountingCodeApprovedAt,
        approvedBy: event.accountingCodeApprovedBy?.name ?? null,
        orders: ordersOf.get(id) ?? orderCodeSummary([], null),
        pending: pendingOf.get(id) ?? 0,
        toCorrect: toCorrect.get(id) ?? [],
      },
    ];
  });

  return { rows, counts: { open: open.length, approved: approved.length }, page: current, pages };
}

/**
 * Per verkoop de betalingen die in Transacties nog onder een andere code staan
 * dan `code`, de code die de verkoop nu heeft. Enkel wat nog aan een betaling
 * van de site hangt: een keuze met de hand maakt die koppeling los
 * (`changeTransactions`), en dan is er niets meer te verbeteren.
 */
async function paymentsToCorrectFor(events: Array<{ id: string; code: string }>): Promise<Map<string, OrderCodeCount[]>> {
  const result = new Map<string, OrderCodeCount[]>();
  if (events.length === 0) return result;
  const [payments, periods] = await Promise.all([
    prisma.incomeTransaction.findMany({
      where: { ticketPayment: { order: { eventId: { in: events.map((event) => event.id) } } } },
      select: {
        accountingCode: true,
        accountingCodeName: true,
        periodMonth: true,
        rule: true,
        excluded: true,
        ticketPayment: { select: { order: { select: { eventId: true } } } },
      },
    }),
    listClosedPeriods(),
  ]);
  const isLocked = lockedMonthTest(periods);
  for (const event of events) {
    const own = payments
      .filter((payment) => payment.ticketPayment?.order.eventId === event.id)
      .map((payment) => ({
        code: payment.accountingCode,
        name: payment.accountingCodeName,
        month: payment.periodMonth ? dateToMonth(payment.periodMonth) : null,
        rule: payment.rule,
        excluded: payment.excluded,
      }));
    result.set(event.id, paymentsToCorrect(own, event.code, isLocked));
  }
  return result;
}

export type ApproveOutcome =
  | {
      ok: true;
      /** De code stond al goedgekeurd (een dubbele klik); er veranderde niets. */
      already: boolean;
      title: string;
      code: { code: string; name: string };
      /** De code die de verkoop had, wanneer Beheer een andere koos. */
      replaced: { code: string; name: string } | null;
      /**
       * Bestellingen die een andere code houden dan de goedgekeurde: online
       * betaald, of nog wachtend op betaling (`KEEPS_CODE`).
       */
      otherOrders: number;
    }
  | { ok: false; error: "NOT_FOUND" | "CODE_NOT_FOUND" | "CODE_CHANGED" };

/**
 * Keurt de code van één verkoop goed, of zet er een andere op en keurt die
 * goed. `expectedCodeId` is de code die de pagina toonde: koos de post er
 * intussen een andere, dan verandert er niets (`CODE_CHANGED`).
 *
 * Een andere code geldt enkel voor bestellingen vanaf nu: een bestelling
 * houdt haar kopie (`TicketOrder.accountingCode`), want dat is wat er in de
 * betaalinfo bij de provider stond.
 */
export async function approveTicketCode(input: {
  eventId: string;
  expectedCodeId: string | null;
  codeId: string;
  userId: string;
}): Promise<ApproveOutcome> {
  const code = await prisma.accountingCode.findUnique({
    where: { id: input.codeId },
    select: { id: true, code: true, name: true },
  });
  if (!code) return { ok: false, error: "CODE_NOT_FOUND" };

  return prisma.$transaction(async (tx) => {
    const event = await tx.ticketEvent.findUnique({
      where: { id: input.eventId },
      select: {
        id: true,
        titleNl: true,
        accountingCodeId: true,
        accountingCodeApprovedId: true,
        accountingCode: { select: { code: true, name: true } },
      },
    });
    if (!event) return { ok: false, error: "NOT_FOUND" } as const;
    const decision = approvalDecision({ stored: event, expectedCodeId: input.expectedCodeId, codeId: code.id });
    if (decision === "changed") return { ok: false, error: "CODE_CHANGED" } as const;
    if (decision === "already") {
      // Geen nieuwe goedkeuring en geen auditregel: wie en wanneer blijft dat
      // van de eerste klik.
      return { ok: true, already: true, title: event.titleNl, code: { code: code.code, name: code.name }, replaced: null, otherOrders: 0 } as const;
    }
    // Voorwaardelijk bijwerken: zo wint een wijziging van de post die net
    // tussen het lezen en het schrijven valt ook niet stil, en stempelt een
    // tweede klik die tegelijk binnenkomt de goedkeuring niet opnieuw.
    const { count } = await tx.ticketEvent.updateMany({
      where: { id: event.id, accountingCodeId: input.expectedCodeId, ...notApprovedWith(code.id) },
      data: {
        accountingCodeId: code.id,
        accountingCodeApprovedId: code.id,
        accountingCodeApprovedAt: new Date(),
        accountingCodeApprovedById: input.userId,
      },
    });
    if (count === 0) {
      // Wie won: de post met een andere code, of een tweede klik die al goedkeurde?
      const stored = await tx.ticketEvent.findUnique({
        where: { id: event.id },
        select: { accountingCodeId: true, accountingCodeApprovedId: true },
      });
      if (stored && approvalDecision({ stored, expectedCodeId: input.expectedCodeId, codeId: code.id }) === "already") {
        return { ok: true, already: true, title: event.titleNl, code: { code: code.code, name: code.name }, replaced: null, otherOrders: 0 } as const;
      }
      return { ok: false, error: "CODE_CHANGED" } as const;
    }

    const replaced = event.accountingCodeId !== code.id ? event.accountingCode : null;
    await tx.ticketAuditLog.create({
      data: {
        eventId: event.id,
        actorUserId: input.userId,
        action: replaced || !event.accountingCodeId ? "EVENT_UPDATED" : "ACCOUNTING_CODE_APPROVED",
        entityType: "TicketEvent",
        entityId: event.id,
        metadata: {
          accountingCode:
            event.accountingCodeId === code.id ? code.code : { from: event.accountingCode?.code ?? null, to: code.code },
          approvedFrom: "inkomsten",
        },
      },
    });
    // Alles min wat al onder deze code staat: een "niet gelijk aan" liet de
    // bestellingen zonder code (NULL) weg.
    const [kept, same] = await Promise.all([
      tx.ticketOrder.count({ where: { eventId: event.id, ...KEEPS_CODE } }),
      tx.ticketOrder.count({ where: { eventId: event.id, ...KEEPS_CODE, accountingCode: code.code } }),
    ]);
    return {
      ok: true,
      already: false,
      title: event.titleNl,
      code: { code: code.code, name: code.name },
      replaced,
      otherOrders: kept - same,
    } as const;
  });
}

export type BulkApproveOutcome = {
  approved: Array<{ id: string; title: string; code: string }>;
  /** Stond al goedgekeurd met die code (een tweede tabblad, een dubbele klik). */
  already: number;
  /** Heeft niet meer de code die de pagina toonde, of bestaat niet meer. */
  changed: number;
};

/**
 * Keurt de aangevinkte verkopen goed met de code die de pagina toonde. Wat
 * intussen een andere code kreeg, of al goedgekeurd was, slaat ze over; de
 * uitkomst telt die twee apart, want enkel het eerste is iets om na te kijken.
 */
export async function approveTicketCodes(items: ApprovalItem[], userId: string): Promise<BulkApproveOutcome> {
  if (items.length === 0) return { approved: [], already: 0, changed: 0 };
  // Altijd in dezelfde volgorde: twee keer tegelijk goedkeuren met overlappende
  // vinkjes neemt de rijen dan in dezelfde volgorde op slot, zonder deadlock.
  const ordered = [...items].sort((a, b) => (a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0));
  // Tot `MAX_APPROVAL_ITEMS` (200) keer bijwerken na elkaar, in één transactie:
  // de standaard van Prisma (5 seconden) is daarvoor te krap.
  return prisma.$transaction(async (tx) => {
    const events = await tx.ticketEvent.findMany({
      where: { id: { in: ordered.map((item) => item.eventId) } },
      select: {
        id: true,
        titleNl: true,
        accountingCodeId: true,
        accountingCodeApprovedId: true,
        accountingCode: { select: { code: true } },
      },
    });
    const byId = new Map(events.map((event) => [event.id, event]));
    const now = new Date();
    const approved: BulkApproveOutcome["approved"] = [];
    let already = 0;
    let changed = 0;
    for (const item of ordered) {
      const event = byId.get(item.eventId);
      if (!event?.accountingCode) {
        changed += 1;
        continue;
      }
      const decision = approvalDecision({ stored: event, expectedCodeId: item.codeId, codeId: item.codeId });
      if (decision === "already") {
        already += 1;
        continue;
      }
      if (decision === "changed") {
        changed += 1;
        continue;
      }
      const { count } = await tx.ticketEvent.updateMany({
        where: { id: event.id, accountingCodeId: item.codeId, ...notApprovedWith(item.codeId) },
        data: { accountingCodeApprovedId: item.codeId, accountingCodeApprovedAt: now, accountingCodeApprovedById: userId },
      });
      if (count === 0) {
        // Tussen het lezen en het schrijven veranderde er iets: kijk wat.
        const stored = await tx.ticketEvent.findUnique({
          where: { id: event.id },
          select: { accountingCodeId: true, accountingCodeApprovedId: true },
        });
        if (stored && approvalDecision({ stored, expectedCodeId: item.codeId, codeId: item.codeId }) === "already") already += 1;
        else changed += 1;
        continue;
      }
      approved.push({ id: event.id, title: event.titleNl, code: event.accountingCode.code });
    }
    if (approved.length > 0) {
      await tx.ticketAuditLog.createMany({
        data: approved.map((event) => ({
          eventId: event.id,
          actorUserId: userId,
          action: "ACCOUNTING_CODE_APPROVED",
          entityType: "TicketEvent",
          entityId: event.id,
          metadata: { accountingCode: event.code, approvedFrom: "inkomsten" },
        })),
      });
    }
    return { approved, already, changed };
  }, { timeout: 15_000 });
}

export type WithdrawOutcome =
  | {
      ok: true;
      title: string;
      /** Er was geen goedkeuring meer om terug te draaien (een dubbele klik); er veranderde niets. */
      already: boolean;
    }
  | { ok: false; error: "NOT_FOUND" };

/** Zet een goedgekeurde verkoop terug bij "Na te kijken"; de code zelf blijft. */
export async function withdrawTicketCodeApproval(eventId: string, userId: string): Promise<WithdrawOutcome> {
  return prisma.$transaction(async (tx) => {
    const event = await tx.ticketEvent.findUnique({
      where: { id: eventId },
      select: { id: true, titleNl: true, accountingCode: { select: { code: true } } },
    });
    if (!event) return { ok: false, error: "NOT_FOUND" } as const;
    // Enkel wat nog goedgekeurd is: een tweede klik schrijft geen tweede auditregel.
    const { count } = await tx.ticketEvent.updateMany({
      where: { id: event.id, accountingCodeApprovedId: { not: null } },
      data: { accountingCodeApprovedId: null, accountingCodeApprovedAt: null, accountingCodeApprovedById: null },
    });
    if (count === 0) return { ok: true, title: event.titleNl, already: true } as const;
    await tx.ticketAuditLog.create({
      data: {
        eventId: event.id,
        actorUserId: userId,
        action: "ACCOUNTING_CODE_APPROVAL_WITHDRAWN",
        entityType: "TicketEvent",
        entityId: event.id,
        metadata: { accountingCode: event.accountingCode?.code ?? null, approvedFrom: "inkomsten" },
      },
    });
    return { ok: true, title: event.titleNl, already: false } as const;
  });
}

/**
 * Nog niet goedgekeurd met deze code. Twee voorwaarden: een "niet gelijk aan"
 * laat in SQL de verkopen zonder goedkeuring (NULL) weg.
 */
function notApprovedWith(codeId: string): Prisma.TicketEventWhereInput {
  return { OR: [{ accountingCodeApprovedId: null }, { accountingCodeApprovedId: { not: codeId } }] };
}

/** De verkoop bij `?ticketverkoop=` in Transacties, voor de zin boven de lijst. */
export async function describeTicketEvent(id: string): Promise<{ title: string; code: string | null } | null> {
  const event = await prisma.ticketEvent.findUnique({
    where: { id },
    select: { titleNl: true, accountingCode: { select: { code: true, name: true } } },
  });
  if (!event) return null;
  return { title: event.titleNl, code: event.accountingCode ? `${event.accountingCode.code} ${event.accountingCode.name}` : null };
}
