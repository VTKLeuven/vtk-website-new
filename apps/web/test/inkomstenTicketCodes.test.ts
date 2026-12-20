import { describe, expect, it } from "vitest";
import {
  approvalDecision,
  MAX_APPROVAL_ITEMS,
  needsCodeReview,
  orderCodeSummary,
  parseApprovalItems,
  paymentsToCorrect,
  sortApproved,
  sortForReview,
  ticketCodeState,
  ticketCodeToWrite,
  type LinkedPayment,
  type TicketCodeInput,
  type TicketCodeState,
} from "@/lib/inkomsten/ticketCodes";

const now = new Date("2026-12-08T12:00:00Z");
const event = (over: Partial<TicketCodeInput>): TicketCodeInput => ({
  status: "PUBLISHED",
  accountingCodeId: "code-a",
  accountingCodeApprovedId: null,
  endsAt: new Date("2026-12-20T22:00:00Z"),
  ...over,
});

describe("ticketCodeState", () => {
  it("een code die Beheer nog niet zag, is na te kijken", () => {
    expect(ticketCodeState(event({}), now)).toBe("open");
  });

  it("goedgekeurd is: de goedgekeurde code is de huidige", () => {
    expect(ticketCodeState(event({ accountingCodeApprovedId: "code-a" }), now)).toBe("approved");
  });

  it("kiest de post na de goedkeuring een andere code, dan is ze weer na te kijken", () => {
    const state = ticketCodeState(event({ accountingCodeId: "code-b", accountingCodeApprovedId: "code-a" }), now);
    expect(state).toBe("changed");
    expect(needsCodeReview(state)).toBe(true);
  });

  it("een concept met een code staat er ook: Beheer ziet de code liefst voor de eerste bestelling", () => {
    expect(ticketCodeState(event({ status: "DRAFT" }), now)).toBe("open");
  });

  it("de historiek met een code staat er ook, tot Beheer ze goedkeurt", () => {
    const past = event({ status: "ARCHIVED", endsAt: new Date("2025-03-01T22:00:00Z") });
    expect(ticketCodeState(past, now)).toBe("open");
  });

  it("zonder code maar nog te koop: de code verdween uit het register", () => {
    expect(ticketCodeState(event({ accountingCodeId: null }), now)).toBe("missing");
    expect(ticketCodeState(event({ accountingCodeId: null, status: "SALES_PAUSED" }), now)).toBe("missing");
  });

  it("zonder code en niets meer te verkopen is er niets na te kijken", () => {
    // Van voor de boekhoudcodes.
    expect(ticketCodeState(event({ accountingCodeId: null, endsAt: new Date("2025-03-01T22:00:00Z") }), now)).toBe("none");
    // Een concept waarvoor de post nog niets koos (de MCP maakt er zo een).
    expect(ticketCodeState(event({ accountingCodeId: null, status: "DRAFT" }), now)).toBe("none");
    expect(ticketCodeState(event({ accountingCodeId: null, status: "SALES_CLOSED" }), now)).toBe("none");
    expect(needsCodeReview("none")).toBe(false);
  });

  it("een verdwenen code is nooit goedgekeurd, ook niet met een oude goedkeuring", () => {
    expect(ticketCodeState(event({ accountingCodeId: null, accountingCodeApprovedId: "code-a" }), now)).toBe("missing");
  });

  it("goedgekeurd staat niet bij Na te kijken", () => {
    expect(needsCodeReview("approved")).toBe(false);
    expect(needsCodeReview("open")).toBe(true);
    expect(needsCodeReview("missing")).toBe(true);
  });
});

describe("orderCodeSummary", () => {
  it("telt de bestellingen onder de huidige code, en wat onder een andere staat", () => {
    const summary = orderCodeSummary(
      [
        { code: "700100", name: "Activiteiten", count: 12 },
        { code: "700120 12002", name: "Cantussen", count: 3 },
      ],
      "700120 12002",
    );
    expect(summary.total).toBe(15);
    expect(summary.otherCount).toBe(12);
    // De huidige code eerst.
    expect(summary.lines.map((line) => [line.code, line.current])).toEqual([
      ["700120 12002", true],
      ["700100", false],
    ]);
  });

  it("een hernoemde code telt één keer, onder de eerste naam", () => {
    const summary = orderCodeSummary(
      [
        { code: "700100", name: "Activiteiten", count: 4 },
        { code: "700100", name: "Activiteiten (oud)", count: 2 },
      ],
      "700100",
    );
    expect(summary.lines).toEqual([{ code: "700100", name: "Activiteiten", count: 6, current: true }]);
    expect(summary.otherCount).toBe(0);
  });

  it("bestellingen zonder code staan achteraan en tellen als een andere code", () => {
    const summary = orderCodeSummary(
      [
        { code: null, name: null, count: 5 },
        { code: "700200", name: "Sport", count: 1 },
        { code: "700100", name: "Activiteiten", count: 2 },
      ],
      "700100",
    );
    expect(summary.lines.map((line) => line.code)).toEqual(["700100", "700200", null]);
    expect(summary.otherCount).toBe(6);
  });

  it("zonder huidige code is alles een andere code", () => {
    const summary = orderCodeSummary([{ code: "700100", name: "Activiteiten", count: 3 }], null);
    expect(summary.lines[0].current).toBe(false);
    expect(summary.otherCount).toBe(3);
  });

  it("niets verkocht is een lege lijst", () => {
    expect(orderCodeSummary([], "700100")).toEqual({ lines: [], total: 0, otherCount: 0 });
  });
});

describe("parseApprovalItems", () => {
  it("leest verkoop en code, zonder dubbels of rommel", () => {
    expect(parseApprovalItems(["ev1:code-a", " ev2:code-b ", "ev1:code-c", "ev3", ":x", "ev4:", "a b:c", 42, null])).toEqual([
      { eventId: "ev1", codeId: "code-a" },
      { eventId: "ev2", codeId: "code-b" },
    ]);
  });

  it("neemt er hoogstens een begrensd aantal", () => {
    const values = Array.from({ length: MAX_APPROVAL_ITEMS + 5 }, (_, index) => `ev${index}:code`);
    expect(parseApprovalItems(values)).toHaveLength(MAX_APPROVAL_ITEMS);
  });
});

describe("sortForReview", () => {
  const row = (id: string, state: TicketCodeState, day: string) => ({ id, state, createdAt: new Date(`${day}T12:00:00Z`) });

  it("zet een gewijzigde code en een verkoop zonder code bovenaan, ook als ze oud zijn", () => {
    const rows = [
      row("nieuw", "open", "2026-12-01"),
      row("oud-gewijzigd", "changed", "2025-02-01"),
      row("ouder", "open", "2025-10-01"),
      row("zonder-code", "missing", "2026-03-01"),
    ];
    expect(sortForReview(rows).map((r) => r.id)).toEqual(["zonder-code", "oud-gewijzigd", "nieuw", "ouder"]);
  });

  it("laat de invoer staan", () => {
    const rows = [row("a", "open", "2025-01-01"), row("b", "changed", "2025-01-02")];
    sortForReview(rows);
    expect(rows.map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("beslist bij een gelijke stand op de id, hoe de invoer ook staat", () => {
    // Anders toont een volgende pagina een rij twee keer, of nooit.
    const rows = [row("c", "open", "2026-01-01"), row("a", "open", "2026-01-01"), row("b", "open", "2026-01-01")];
    expect(sortForReview(rows).map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(sortForReview([...rows].reverse()).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
});

describe("sortApproved", () => {
  const row = (id: string, at: string | null) => ({ id, accountingCodeApprovedAt: at ? new Date(at) : null });

  it("laatst goedgekeurd eerst", () => {
    const rows = [row("a", "2026-12-01T10:00:00Z"), row("b", "2026-12-03T10:00:00Z"), row("c", "2026-12-02T10:00:00Z")];
    expect(sortApproved(rows).map((r) => r.id)).toEqual(["b", "c", "a"]);
  });

  it("meerdere tegelijk goedgekeurd: zelfde tijdstip, dan op id", () => {
    const at = "2026-12-05T09:00:00Z";
    const rows = [row("z", at), row("m", at), row("a", at)];
    expect(sortApproved(rows).map((r) => r.id)).toEqual(["a", "m", "z"]);
  });
});

describe("paymentsToCorrect", () => {
  const payment = (over: Partial<LinkedPayment>): LinkedPayment => ({
    code: "700100",
    name: "Activiteiten",
    month: "2026-11",
    rule: "WEBSITE",
    excluded: false,
    ...over,
  });
  const open = () => false;

  it("telt de betalingen onder een andere code dan de huidige, per code", () => {
    const rows = [payment({}), payment({}), payment({ code: "700120", name: "Cantussen" }), payment({ code: "700200" })];
    expect(paymentsToCorrect(rows, "700200", open)).toEqual([
      { code: "700100", name: "Activiteiten", count: 2 },
      { code: "700120", name: "Cantussen", count: 1 },
    ]);
  });

  it("is leeg zodra alles onder de huidige code staat", () => {
    expect(paymentsToCorrect([payment({ code: "700200" })], "700200", open)).toEqual([]);
  });

  it("een keuze met de hand is beslist, ook als de koppeling bleef", () => {
    expect(paymentsToCorrect([payment({ rule: "MANUAL" })], "700200", open)).toEqual([]);
  });

  it("laat weg wat niet meetelt en wat in een afgesloten periode valt", () => {
    const locked = (month: string | null) => month === "2026-09";
    expect(paymentsToCorrect([payment({ excluded: true }), payment({ month: "2026-09" })], "700200", locked)).toEqual([]);
  });

  it("telt een betaling zonder code, achteraan", () => {
    const rows = [payment({ code: null, name: null, rule: null }), payment({})];
    expect(paymentsToCorrect(rows, "700200", open)).toEqual([
      { code: "700100", name: "Activiteiten", count: 1 },
      { code: null, name: null, count: 1 },
    ]);
  });

  it("zonder huidige code is er niets om naar te verbeteren", () => {
    expect(paymentsToCorrect([payment({})], null, open)).toEqual([]);
  });
});

describe("ticketCodeToWrite", () => {
  it("schrijft niets wanneer de post het veld niet aanraakte, ook als Beheer intussen een andere code zette", () => {
    // De post opende de instellingen met A; Beheer verbeterde naar C; de post
    // bewaart een andere wijziging. C blijft.
    expect(ticketCodeToWrite({ submitted: "A", loaded: "A", stored: "C" })).toBeNull();
  });

  it("schrijft de keuze wanneer de post zelf een andere code koos", () => {
    expect(ticketCodeToWrite({ submitted: "B", loaded: "A", stored: "A" })).toBe("B");
    // Ook als Beheer intussen iets anders zette: wie het laatst koos, wint, en
    // de verkoop staat dan weer bij Na te kijken.
    expect(ticketCodeToWrite({ submitted: "B", loaded: "A", stored: "C" })).toBe("B");
  });

  it("schrijft niets wanneer de keuze al bewaard staat", () => {
    expect(ticketCodeToWrite({ submitted: "A", loaded: "A", stored: "A" })).toBeNull();
    expect(ticketCodeToWrite({ submitted: "C", loaded: "A", stored: "C" })).toBeNull();
  });

  it("vult een verkoop zonder code altijd in", () => {
    expect(ticketCodeToWrite({ submitted: "A", loaded: null, stored: null })).toBe("A");
    expect(ticketCodeToWrite({ submitted: "A", loaded: "A", stored: null })).toBe("A");
  });

  it("een pagina van voor het veld schrijft wat er gekozen is, zoals voordien", () => {
    expect(ticketCodeToWrite({ submitted: "A", loaded: undefined, stored: "C" })).toBe("A");
  });
});

describe("approvalDecision", () => {
  const stored = (codeId: string | null, approvedId: string | null) => ({
    accountingCodeId: codeId,
    accountingCodeApprovedId: approvedId,
  });

  it("keurt goed wat de pagina toonde", () => {
    expect(approvalDecision({ stored: stored("A", null), expectedCodeId: "A", codeId: "A" })).toBe("approve");
    // Na een wijziging door de post: de nieuwe code opnieuw goedkeuren.
    expect(approvalDecision({ stored: stored("B", "A"), expectedCodeId: "B", codeId: "B" })).toBe("approve");
  });

  it("weigert wanneer de code intussen veranderde", () => {
    expect(approvalDecision({ stored: stored("B", null), expectedCodeId: "A", codeId: "A" })).toBe("changed");
    expect(approvalDecision({ stored: stored("B", null), expectedCodeId: "A", codeId: "C" })).toBe("changed");
  });

  it("een tweede klik op een goedgekeurde code is geen fout", () => {
    expect(approvalDecision({ stored: stored("A", "A"), expectedCodeId: "A", codeId: "A" })).toBe("already");
  });

  it("een andere code kiezen op een goedgekeurde verkoop is wel een wijziging", () => {
    expect(approvalDecision({ stored: stored("A", "A"), expectedCodeId: "A", codeId: "C" })).toBe("approve");
  });

  it("een code zetten op een verkoop zonder code", () => {
    expect(approvalDecision({ stored: stored(null, null), expectedCodeId: null, codeId: "A" })).toBe("approve");
  });
});
