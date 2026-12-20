import { describe, expect, it } from "vitest";
import {
  acceptsAccountingCode,
  accountingCodeKind,
  codesAccepted,
  groupAccountingCodes,
  splitByKind,
} from "@/lib/accounting/codes";
import { cashBookCodeAccepts } from "@/lib/kassas/cashBook";

/*
 * Opbrengsten en kosten in één lijst (Dopl WEBSITE-106): het eerste cijfer zegt
 * wat een code is, en elke keuzelijst biedt enkel aan wat er past. Een
 * ticketverkoop mag nooit op een kostencode terechtkomen.
 */

const row = (id: string, code: string, parentId: string | null = null, sortOrder = 0) => ({
  id,
  code,
  name: id,
  parentId,
  sortOrder,
});

describe("soort van een boekhoudcode", () => {
  it("leest de klasse uit het eerste cijfer, ook met spaties zoals in het rekeningstelsel", () => {
    expect(accountingCodeKind("700100")).toBe("revenue");
    expect(accountingCodeKind("700 100")).toBe("revenue");
    expect(accountingCodeKind("700100 10001")).toBe("revenue");
    expect(accountingCodeKind("600100")).toBe("cost");
    expect(accountingCodeKind("657000 00001")).toBe("cost");
    expect(accountingCodeKind("488000")).toBe("other");
    expect(accountingCodeKind("550000")).toBe("other");
  });

  it("biedt een opbrengst enkel aan waar een opbrengst hoort, en een kost enkel waar een kost hoort", () => {
    expect(acceptsAccountingCode("revenue", "700100")).toBe(true);
    expect(acceptsAccountingCode("revenue", "600100")).toBe(false);
    expect(acceptsAccountingCode("cost", "600100")).toBe(true);
    expect(acceptsAccountingCode("cost", "700100 10001")).toBe(false);
    expect(acceptsAccountingCode("both", "600100")).toBe(true);
    expect(acceptsAccountingCode("both", "700100")).toBe(true);
  });

  it("zet een code van een andere klasse in elke keuzelijst", () => {
    for (const accepts of ["revenue", "cost", "both"] as const) {
      expect(acceptsAccountingCode(accepts, "488000")).toBe(true);
    }
  });

  it("houdt de volgorde en de subcodes bij hun hoofdrekening", () => {
    const codes = [
      row("rev", "700100"),
      row("rev-sub", "700100 10001", "rev"),
      row("cost", "600100"),
      row("cost-sub", "600100 10001", "cost"),
      row("deposit", "488000"),
    ];
    expect(codesAccepted(codes, "revenue").map((code) => code.id)).toEqual(["rev", "rev-sub", "deposit"]);
    expect(codesAccepted(codes, "cost").map((code) => code.id)).toEqual(["cost", "cost-sub", "deposit"]);
    expect(codesAccepted(codes, "both")).toHaveLength(5);
  });

  it("toont opbrengsten, kosten en overige elk apart, in de volgorde van de lijst", () => {
    // In de lijst door elkaar: zo kan ze na een oplading of na slepen staan.
    const groups = groupAccountingCodes([
      row("cost-b", "610000", null, 0),
      row("rev-a", "700100", null, 1),
      row("deposit", "488000", null, 2),
      row("cost-a", "600100", null, 3),
      row("rev-b", "730000", null, 4),
    ]);
    const sections = splitByKind(groups);
    expect(sections.map((section) => [section.kind, section.groups.map((group) => group.main.id)])).toEqual([
      ["revenue", ["rev-a", "rev-b"]],
      ["cost", ["cost-b", "cost-a"]],
      ["other", ["deposit"]],
    ]);
  });

  it("laat een soort zonder codes weg", () => {
    expect(splitByKind(groupAccountingCodes([row("rev", "700100")])).map((section) => section.kind)).toEqual(["revenue"]);
  });
});

describe("boekhoudcode in het kasboek", () => {
  it("geeft een aankoop een kostencode en laat een ontvangst kiezen", () => {
    expect(cashBookCodeAccepts("PURCHASE")).toBe("cost");
    // Statiegeld gaat vaak terug op de kostencode van de drank.
    expect(cashBookCodeAccepts("RECEIPT")).toBe("both");
  });
});
