/**
 * Het kasboek van Beheer: wat er met het cash van de kring gebeurt buiten de
 * kassa's om. Cash naar de bank (storting), van de bank (afhaling), iets met
 * cash betaald (aankoop, altijd met een factuur), of cash dat binnenkwam
 * (ontvangst, altijd met een bewijs). Zie docs/design-decisions.md, "Het
 * kasboek van Beheer".
 *
 * Puur, zodat het scherm en de tests dezelfde regels lezen.
 */

export type CashBookKind = "DEPOSIT" | "WITHDRAWAL" | "PURCHASE" | "RECEIPT";

export const CASH_BOOK_KINDS: readonly CashBookKind[] = ["WITHDRAWAL", "DEPOSIT", "PURCHASE", "RECEIPT"];

export function isCashBookKind(value: unknown): value is CashBookKind {
  return value === "DEPOSIT" || value === "WITHDRAWAL" || value === "PURCHASE" || value === "RECEIPT";
}

export function cashBookKindLabel(kind: CashBookKind, nl: boolean): string {
  return {
    DEPOSIT: nl ? "Storting" : "Deposit",
    WITHDRAWAL: nl ? "Afhaling" : "Withdrawal",
    PURCHASE: nl ? "Aankoop" : "Purchase",
    RECEIPT: nl ? "Ontvangst" : "Receipt",
  }[kind];
}

/**
 * Een aankoop heeft altijd een factuur en een ontvangst altijd een bewijs; een
 * storting of afhaling niet: daar staat de bank zelf garant voor.
 */
export function needsInvoice(kind: CashBookKind): boolean {
  return kind === "PURCHASE" || kind === "RECEIPT";
}

/**
 * Wat de regel met het cash doet: een afhaling en een ontvangst komen erbij,
 * een storting en een aankoop gaan eraf. Het bedrag zelf staat altijd positief
 * in de database.
 */
export function cashEffectCents(entry: { kind: CashBookKind; amountCents: number }): number {
  return entry.kind === "WITHDRAWAL" || entry.kind === "RECEIPT" ? entry.amountCents : -entry.amountCents;
}

export type CashBookTotals = Record<CashBookKind, number> & {
  /** Afhalingen en ontvangsten min stortingen en aankopen: hoeveel cash er netto bijkwam. */
  netCents: number;
};

export function cashBookTotals(entries: ReadonlyArray<{ kind: CashBookKind; amountCents: number }>): CashBookTotals {
  const totals: CashBookTotals = { DEPOSIT: 0, WITHDRAWAL: 0, PURCHASE: 0, RECEIPT: 0, netCents: 0 };
  for (const entry of entries) {
    totals[entry.kind] += entry.amountCents;
    totals.netCents += cashEffectCents(entry);
  }
  return totals;
}
