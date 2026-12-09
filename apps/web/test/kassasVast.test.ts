import { describe, expect, it, vi } from "vitest";
import type { SessionPayload } from "@vtk/auth";

vi.mock("@vtk/db", () => ({ prisma: {} }));
vi.mock("@/lib/session", () => ({ getCurrentSession: vi.fn(), requireSession: vi.fn() }));

import {
  entersCashPerPiece,
  entryCashCents,
  entryValueCents,
  entryVoucherCents,
  voucherValuesFor,
  vouchersText,
  bookPeriodResult,
  bookYearResultCents,
  resultsPerCheckpoint,
  sortEntries,
  withinPostWindow,
  type PermanentEntry,
  type PermanentEntryKind,
} from "@/lib/kassas/permanent";
import { bookPeriodLabel, bookPeriodOf, type BookPeriod } from "@/lib/bookYear";
import { accessFor, brusselsToday, canEditPermanentEntry, permanentTabLabel } from "@/lib/kassas/server";

let sequence = 0;

/** Een regel zoals ze uit de database komt; bonnen aan € 1,20 zoals in CUDITHEOFAK. */
function entry(
  date: string,
  kind: PermanentEntryKind,
  cashCents: number,
  extra: Partial<PermanentEntry> & { at?: string } = {},
): PermanentEntry {
  sequence += 1;
  return {
    id: `e${sequence}`,
    kind,
    date: new Date(`${date}T00:00:00.000Z`),
    createdAt: new Date(extra.at ?? `${date}T12:00:00.000Z`),
    cashCents,
    shiftVouchers: 0,
    elixirVouchers: 0,
    guidoVouchers: 0,
    sandwichVouchers: 0,
    shiftVoucherValueCents: 120,
    elixirVoucherValueCents: 120,
    guidoVoucherValueCents: 100,
    sandwichVoucherValueCents: 260,
    closesRegister: false,
    ...extra,
  };
}

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
// Periodes van het boekjaar van Beheer: Q3 is augustus en september, juli staat apart.
const Q3_2026: BookPeriod = { bookYear: 2026, name: "Q3" };
const Q4_2026: BookPeriod = { bookYear: 2026, name: "Q4" };
const Q1_2027: BookPeriod = { bookYear: 2026, name: "Q1" };
const Q2_2027: BookPeriod = { bookYear: 2026, name: "Q2" };
const JULY_2027: BookPeriod = { bookYear: 2026, name: "JULY" };
const Q3_2027: BookPeriod = { bookYear: 2027, name: "Q3" };

function resultOf(entries: PermanentEntry[], period: BookPeriod, today: string): number | string {
  const result = bookPeriodResult(sortEntries(entries), period, day(today));
  return result.state === "done" ? result.resultCents : result.state;
}

describe("vaste kassa's: winst per kwartaal", () => {
  // De voorbeelden van het ontwerpbord, zodat het scherm en de rekensom kloppen.
  const theokot = [
    entry("2026-09-22", "HANDED_OUT", 30_000),
    entry("2026-09-30", "COUNT", 61_240, { shiftVouchers: 14 }),
    entry("2026-10-14", "RETURNED", 40_000),
    entry("2026-11-18", "RETURNED", 50_000),
    entry("2026-12-02", "HANDED_OUT", 5_000),
    entry("2026-12-19", "COUNT", 45_510, { shiftVouchers: 61 }),
  ];

  it("rekent binnengekomen min uitgegaan, enkel in cash", () => {
    // 612,40 - 300 startkassa; de 14 bonnen tellen voor Beheer niet mee.
    expect(resultOf(theokot, Q3_2026, "2027-01-06")).toBe(31_240);
    // 455,10 + 900 terug - 612,40 opening - 50 meegegeven.
    expect(resultOf(theokot, Q4_2026, "2027-01-06")).toBe(69_270);
    expect(bookYearResultCents(sortEntries(theokot), 2026, day("2027-01-06"))).toBe(100_510);
  });

  it("telt de bonnen wel in wat de post telde, en niet in het cash voor Beheer", () => {
    const count = entry("2026-12-19", "COUNT", 45_510, { shiftVouchers: 2, elixirVouchers: 1, guidoVouchers: 3, sandwichVouchers: 2 });
    // 2 × 1,20 + 1 × 1,20 + 3 × 1,00 + 2 × 2,60.
    expect(entryVoucherCents(count)).toBe(1_180);
    expect(entryValueCents(count)).toBe(45_510 + 1_180);
    expect(entryCashCents(count)).toBe(45_510);
    expect(vouchersText(count, true)).toEqual([
      "2 shiftersbonnen",
      "1 elixirbon",
      "3 Guidobonnen",
      "2 bonnen voor een gratis broodje",
    ]);
  });

  it("klikt de waarde van een nieuwe bonsoort vast bij een oude regel", () => {
    const current = { shiftVoucherValueCents: 150, elixirVoucherValueCents: 150, guidoVoucherValueCents: 100, sandwichVoucherValueCents: 260 };
    // Een regel van voor de Guidobonnen: die soort stond op 0, met 0 stuks.
    const old = entry("2026-10-01", "COUNT", 10_000, { shiftVouchers: 4, guidoVoucherValueCents: 0, sandwichVoucherValueCents: 0 });
    expect(voucherValuesFor(old, current)).toEqual({
      shiftVoucherValueCents: 120,
      elixirVoucherValueCents: 120,
      guidoVoucherValueCents: 100,
      sandwichVoucherValueCents: 260,
    });
    expect(voucherValuesFor(null, current)).toEqual(current);
  });

  it("onderscheidt een lopend kwartaal van een kwartaal zonder telling", () => {
    const fakbar = [
      entry("2026-09-23", "HANDED_OUT", 25_000),
      entry("2026-10-28", "RETURNED", 80_000),
      entry("2026-11-25", "RETURNED", 120_000),
      entry("2026-12-18", "COUNT", 70_260, { shiftVouchers: 25, elixirVouchers: 40 }),
    ];
    // Op 24 oktober stond enkel de startkassa er.
    const october = fakbar.slice(0, 1);
    expect(resultOf(october, Q3_2026, "2026-10-24")).toBe("missing");
    expect(resultOf(october, Q4_2026, "2026-10-24")).toBe("open");
    expect(resultOf(october, Q1_2027, "2026-10-24")).toBe("future");
    // Zonder telling eind september schuift die winst mee naar het vierde kwartaal.
    expect(resultOf(fakbar, Q4_2026, "2027-01-06")).toBe(245_260);
  });

  it("verandert de som niet door een tussentijdse telling", () => {
    const cudi = [
      entry("2026-09-21", "HANDED_OUT", 20_000),
      entry("2026-09-30", "COUNT", 184_230),
      entry("2026-10-08", "RETURNED", 150_000),
      entry("2026-11-05", "COUNT", 39_810),
      entry("2026-12-22", "COUNT", 61_080),
    ];
    const sorted = sortEntries(cudi);
    const perCount = resultsPerCheckpoint(sorted);
    expect(perCount.get(cudi[3].id)?.resultCents).toBe(5_580);
    expect(perCount.get(cudi[4].id)?.resultCents).toBe(21_270);
    expect(resultOf(cudi, Q4_2026, "2027-01-06")).toBe(5_580 + 21_270);
  });

  it("zet de kassa op nul na een volledige teruggave", () => {
    const year = [
      entry("2026-09-22", "HANDED_OUT", 30_000),
      entry("2027-03-31", "COUNT", 50_000),
      entry("2027-06-28", "RETURNED", 60_000, { closesRegister: true }),
      entry("2027-09-20", "HANDED_OUT", 30_000),
      entry("2027-09-30", "COUNT", 40_000),
    ];
    expect(resultOf(year, Q2_2027, "2027-10-10")).toBe(10_000);
    // Juli: de kassa was volledig terug en er gebeurde niets, dus niets te tellen.
    expect(resultOf(year, JULY_2027, "2027-10-10")).toBe("idle");
    // Het nieuwe jaar begint van nul, niet van de telling van maart.
    expect(resultOf(year, Q3_2027, "2027-10-10")).toBe(10_000);
  });

  it("volgt op dezelfde dag de volgorde van ingeven", () => {
    const sameDay = [
      entry("2026-12-31", "RETURNED", 10_000, { at: "2026-12-31T15:00:00.000Z" }),
      entry("2026-12-31", "COUNT", 50_000, { at: "2026-12-31T10:00:00.000Z" }),
      entry("2027-02-01", "COUNT", 45_000),
    ];
    // De afgifte van na de telling hoort bij de volgende periode, niet bij Q4.
    expect(resultOf(sameDay, Q4_2026, "2027-04-02")).toBe(50_000);
    expect(resultOf(sameDay, Q1_2027, "2027-04-02")).toBe(45_000 + 10_000 - 50_000);
  });
});

describe("vaste kassa's: per munt en briefje", () => {
  it("elke nieuwe regel gaat per coupure", () => {
    expect(entersCashPerPiece("HANDED_OUT", null, "")).toBe(true);
    expect(entersCashPerPiece("RETURNED", null, "")).toBe(true);
    expect(entersCashPerPiece("COUNT", null, "")).toBe(true);
  });

  it("een regel met coupures opent weer met haar raster", () => {
    expect(entersCashPerPiece("HANDED_OUT", { "200": 25 }, "50,00")).toBe(true);
    expect(entersCashPerPiece("RETURNED", { "5000": 2 }, "100,00")).toBe(true);
  });

  it("een oudere regel met enkel een bedrag houdt haar bedragveld", () => {
    expect(entersCashPerPiece("HANDED_OUT", null, "75,00")).toBe(false);
    expect(entersCashPerPiece("RETURNED", null, "125,50")).toBe(false);
  });

  it("een teruggave zonder cash (enkel bonnen) heeft geen bedrag te verliezen", () => {
    expect(entersCashPerPiece("RETURNED", null, "")).toBe(true);
  });
});

describe("vaste kassa's: kwartalen en jaren", () => {
  it("noemt de periodes van het boekjaar, met juli apart", () => {
    expect(bookPeriodOf(day("2026-12-31"))).toEqual(Q4_2026);
    expect(bookPeriodLabel(Q3_2026, true)).toBe("Augustus en september 2026");
    expect(bookPeriodLabel(Q4_2026, true)).toBe("Oktober tot december 2026");
    expect(bookPeriodLabel(Q1_2027, false)).toBe("January to March 2027");
    expect(bookPeriodLabel(JULY_2027, true)).toBe("Juli 2027");
  });

  it("rekent juli als een eigen periode, niet in het derde kwartaal", () => {
    const summer = [
      entry("2027-06-29", "COUNT", 30_000),
      entry("2027-07-20", "RETURNED", 5_000),
      entry("2027-07-31", "COUNT", 40_000),
      entry("2027-09-30", "COUNT", 46_000),
    ];
    // 400 + 50 terug - 300 opening: de winst van juli, bij het boekjaar 26-27.
    expect(resultOf(summer, JULY_2027, "2027-10-10")).toBe(15_000);
    // Q3 begint pas op 1 augustus, met de telling van 31 juli als opening.
    expect(resultOf(summer, Q3_2027, "2027-10-10")).toBe(6_000);
    // Blijft de kassa bij de post en telt niemand eind juli, dan ontbreekt die telling.
    expect(resultOf(summer.slice(0, 2), JULY_2027, "2027-08-02")).toBe("missing");
    expect(resultOf(summer.slice(0, 1), JULY_2027, "2027-07-20")).toBe("open");
  });

  it("neemt vandaag op de Brusselse kalender", () => {
    // 23:30 UTC op 31 december is al nieuwjaar in Brussel.
    expect(brusselsToday(new Date("2026-12-31T23:30:00.000Z"))).toEqual(day("2027-01-01"));
  });
});

function session(groups: Array<{ id: string; code: string }>, permissions: string[]): SessionPayload {
  return {
    user: { id: "me", isSuperAdmin: false },
    permissions,
    groups: groups.map((group) => ({ ...group, nameNl: group.code === "THEOKOT" ? "Theokot" : group.code, nameEn: group.code })),
  } as unknown as SessionPayload;
}

describe("vaste kassa's: wie mag wat", () => {
  const today = day("2026-12-31");
  const theo = { id: "theo", code: "THEOKOT" };
  const post = accessFor(session([theo], ["cashRegisters.request"]));
  const manager = accessFor(session([], ["cashRegisters.manage"]));

  it("laat de post haar eigen tellingen van de laatste veertien dagen aanpassen", () => {
    expect(canEditPermanentEntry(post, { groupId: "theo", kind: "COUNT", date: day("2026-12-17") }, today)).toBe(true);
    expect(canEditPermanentEntry(post, { groupId: "theo", kind: "COUNT", date: day("2026-12-16") }, today)).toBe(false);
    expect(canEditPermanentEntry(post, { groupId: "fak", kind: "COUNT", date: today }, today)).toBe(false);
  });

  it("laat meegeven en teruggeven aan Beheer", () => {
    expect(canEditPermanentEntry(post, { groupId: "theo", kind: "RETURNED", date: today }, today)).toBe(false);
    expect(canEditPermanentEntry(manager, { groupId: "theo", kind: "RETURNED", date: day("2025-01-01") }, today)).toBe(true);
  });

  it("weigert een datum in de toekomst in het venster van de post", () => {
    expect(withinPostWindow(day("2027-01-01"), today)).toBe(false);
  });

  it("noemt het tabblad naar de eigen post", () => {
    expect(permanentTabLabel(post, "nl")).toBe("Kassa Theokot");
    expect(permanentTabLabel(manager, "nl")).toBe("Vaste kassa's");
    expect(permanentTabLabel(accessFor(session([{ id: "cult", code: "CULTUUR" }], ["cashRegisters.request"])), "nl")).toBeNull();
  });
});
