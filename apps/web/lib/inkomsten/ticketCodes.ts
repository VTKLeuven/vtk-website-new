/**
 * De boekhoudcode van een ticketverkoop nakijken (Dopl WEBSITE-96): welke
 * verkopen Beheer nog moet goedkeuren, en wat er al verkocht is onder welke
 * code. Puur; de database staat in `ticketCodesServer.ts`. Zie
 * docs/inkomsten.md, "Ticketverkopen".
 */

export type TicketEventStatusCode = "DRAFT" | "PUBLISHED" | "SALES_PAUSED" | "SALES_CLOSED" | "CANCELLED" | "ARCHIVED";

export type TicketCodeInput = {
  status: TicketEventStatusCode;
  accountingCodeId: string | null;
  accountingCodeApprovedId: string | null;
  endsAt: Date;
};

/**
 * - `approved`: Beheer keurde de huidige code goed.
 * - `open`: een code die Beheer nog niet goedkeurde.
 * - `changed`: Beheer keurde een andere code goed, en sindsdien koos iemand
 *   een nieuwe. Terug bij "Na te kijken" (keuze van Beheer).
 * - `missing`: geen code, terwijl de verkoop nog verkoopt. Kan enkel wanneer
 *   de code uit het register verdween: publiceren vraagt er een.
 * - `none`: geen code en niets meer te verkopen (van voor de boekhoudcodes, of
 *   een concept waarvoor de post nog niets koos). Niets na te kijken.
 */
export type TicketCodeState = "approved" | "open" | "changed" | "missing" | "none";

/** Statussen waarin een verkoop nog bestellingen kan krijgen. */
const SELLING: readonly TicketEventStatusCode[] = ["PUBLISHED", "SALES_PAUSED"];

export function ticketCodeState(event: TicketCodeInput, now: Date): TicketCodeState {
  if (!event.accountingCodeId) {
    return SELLING.includes(event.status) && event.endsAt > now ? "missing" : "none";
  }
  if (event.accountingCodeApprovedId === event.accountingCodeId) return "approved";
  return event.accountingCodeApprovedId ? "changed" : "open";
}

/** Staat de verkoop bij "Na te kijken"? Ook een concept: Beheer ziet de code liefst voor de eerste bestelling. */
export function needsCodeReview(state: TicketCodeState): boolean {
  return state === "open" || state === "changed" || state === "missing";
}

/**
 * De volgorde van "Na te kijken": eerst wat aandacht vraagt (een code die na
 * de goedkeuring veranderde, of een verkoop die loopt zonder code), dan de
 * rest, telkens nieuwste verkoop eerst. Bij de start staat de hele historiek
 * open; zonder deze volgorde zakte een gewijzigde code daarin weg.
 *
 * Bij een gelijke stand beslist de id: de lijst loopt over pagina's, en een
 * volgorde die van de database afhangt, toont dan een rij twee keer of nooit.
 */
export function sortForReview<T extends { id: string; state: TicketCodeState; createdAt: Date }>(rows: readonly T[]): T[] {
  const urgent = (state: TicketCodeState) => (state === "changed" || state === "missing" ? 0 : 1);
  return [...rows].sort(
    (a, b) => urgent(a.state) - urgent(b.state) || b.createdAt.getTime() - a.createdAt.getTime() || byId(a, b),
  );
}

/**
 * De volgorde van "Goedgekeurd": laatst goedgekeurd eerst. Meerdere tegelijk
 * goedkeuren geeft elke rij hetzelfde tijdstip, dus ook hier beslist de id.
 */
export function sortApproved<T extends { id: string; accountingCodeApprovedAt: Date | null }>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) => (b.accountingCodeApprovedAt?.getTime() ?? 0) - (a.accountingCodeApprovedAt?.getTime() ?? 0) || byId(a, b),
  );
}

function byId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Welke code het opslaan van de ticketinstellingen schrijft, of `null` om de
 * bewaarde code te laten staan.
 *
 * Het formulier stuurt de code mee waarmee het laadde (`loaded`). Is de keuze
 * daar nog gelijk aan, dan raakte de post het veld niet aan, en dan blijft wat
 * er nu bewaard staat: anders zette een formulier dat al openstond de code die
 * Beheer intussen verbeterde stil terug, en kreeg elke bestelling daarna weer
 * de oude. `undefined` is een pagina van voor dat veld: dan geldt wat er
 * gekozen is, zoals voordien. Zie docs/inkomsten.md, "Ticketverkopen".
 */
export function ticketCodeToWrite(input: {
  submitted: string;
  loaded: string | null | undefined;
  stored: string | null;
}): string | null {
  if (input.submitted === input.stored) return null;
  if (input.stored === null || input.loaded === undefined) return input.submitted;
  return input.submitted === input.loaded ? null : input.submitted;
}

/**
 * Wat goedkeuren met een code doet, gegeven wat er nu bewaard staat:
 * - `changed`: de verkoop heeft niet meer de code die de pagina toonde; er
 *   verandert niets.
 * - `already`: die code is al goedgekeurd (een dubbele klik, een tweede
 *   tabblad); er verandert niets, en dat is geen fout.
 * - `approve`: goedkeuren, eventueel met een andere code.
 */
export function approvalDecision(input: {
  stored: { accountingCodeId: string | null; accountingCodeApprovedId: string | null };
  expectedCodeId: string | null;
  codeId: string;
}): "approve" | "already" | "changed" {
  if (input.stored.accountingCodeId !== input.expectedCodeId) return "changed";
  if (input.stored.accountingCodeId === input.codeId && input.stored.accountingCodeApprovedId === input.codeId) {
    return "already";
  }
  return "approve";
}

/** Een groep bestellingen met dezelfde kopie van de code (`TicketOrder.accountingCode`). */
export type OrderCodeCount = { code: string | null; name: string | null; count: number };

export type OrderCodeLine = OrderCodeCount & {
  /** Dezelfde code als de verkoop nu heeft. */
  current: boolean;
};

export type OrderCodeSummary = {
  lines: OrderCodeLine[];
  total: number;
  /** Bestellingen onder een andere code dan de huidige, of zonder code. */
  otherCount: number;
};

/**
 * Wat er al verkocht is, per code zoals ze op de bestelling staat. Een code die
 * sindsdien hernoemd werd, staat er onder twee namen; die tellen samen, onder
 * de eerste naam. De huidige code eerst, dan de grootste, dan zonder code.
 */
export function orderCodeSummary(rows: OrderCodeCount[], currentCode: string | null): OrderCodeSummary {
  const byCode = new Map<string | null, OrderCodeLine>();
  for (const row of rows) {
    if (row.count <= 0) continue;
    const existing = byCode.get(row.code);
    if (existing) {
      existing.count += row.count;
      existing.name ??= row.name;
    } else {
      byCode.set(row.code, { ...row, current: row.code !== null && row.code === currentCode });
    }
  }
  const lines = [...byCode.values()].sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1;
    if ((a.code === null) !== (b.code === null)) return a.code === null ? 1 : -1;
    return b.count - a.count || (a.code ?? "").localeCompare(b.code ?? "");
  });
  const total = lines.reduce((sum, line) => sum + line.count, 0);
  const otherCount = lines.reduce((sum, line) => sum + (line.current ? 0 : line.count), 0);
  return { lines, total, otherCount };
}

/** Een betaling in Transacties die aan een bestelling van de verkoop hangt (`IncomeTransaction.ticketPaymentId`). */
export type LinkedPayment = {
  code: string | null;
  name: string | null;
  /** De maand waarin ze telt ("2026-10"), of `null` zolang ze niet uitbetaald is. */
  month: string | null;
  rule: string | null;
  excluded: boolean;
};

/**
 * Wat Beheer nog kan verbeteren nadat de code van een verkoop veranderde: de
 * betalingen die in Transacties nog onder een andere code staan, per code.
 *
 * Valt weg zodra Beheer ze verbeterde. Met de hand een code kiezen in
 * Transacties maakt de koppeling los, en wat toch nog gekoppeld is met een
 * keuze met de hand (`MANUAL`), koos Beheer zelf: ook dat is beslist. Wat niet
 * meetelt of in een afgesloten periode valt, is niet meer te verbeteren. Een
 * bestelling zonder betaling in Transacties (de export is nog niet opgeladen)
 * telt hier nog niet: daar is ook nog niets te verbeteren.
 */
export function paymentsToCorrect(
  payments: readonly LinkedPayment[],
  currentCode: string | null,
  isLocked: (month: string | null) => boolean,
): OrderCodeCount[] {
  if (!currentCode) return [];
  const byCode = new Map<string | null, OrderCodeCount>();
  for (const payment of payments) {
    if (payment.excluded || payment.rule === "MANUAL" || payment.code === currentCode || isLocked(payment.month)) continue;
    const existing = byCode.get(payment.code);
    if (existing) {
      existing.count += 1;
      existing.name ??= payment.name;
    } else {
      byCode.set(payment.code, { code: payment.code, name: payment.name, count: 1 });
    }
  }
  return [...byCode.values()].sort((a, b) => {
    if ((a.code === null) !== (b.code === null)) return a.code === null ? 1 : -1;
    return b.count - a.count || (a.code ?? "").localeCompare(b.code ?? "");
  });
}

/** Een aangevinkte rij: de verkoop en de code zoals de pagina ze toonde. */
export type ApprovalItem = { eventId: string; codeId: string };

/** Hoeveel verkopen één keer goedkeuren hoogstens aanneemt: een pagina is er 50. */
export const MAX_APPROVAL_ITEMS = 200;

/**
 * De aangevinkte rijen uit het formulier, `<verkoop>:<code>`. De code reist
 * mee zodat de server enkel goedkeurt wat Beheer zag: koos de post intussen een
 * andere, dan blijft die verkoop staan. Dubbels en onleesbare waarden vallen weg.
 */
export function parseApprovalItems(values: readonly unknown[]): ApprovalItem[] {
  const seen = new Set<string>();
  const items: ApprovalItem[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const match = /^([A-Za-z0-9_-]{1,64}):([A-Za-z0-9_-]{1,64})$/.exec(value.trim());
    if (!match || seen.has(match[1])) continue;
    seen.add(match[1]);
    items.push({ eventId: match[1], codeId: match[2] });
    if (items.length >= MAX_APPROVAL_ITEMS) break;
  }
  return items;
}
