import { describe, expect, it } from "vitest";
import {
  bookPeriodEnd,
  bookPeriodEndLabel,
  bookPeriodFromMonths,
  bookPeriodMonths,
  bookPeriodOf,
  bookPeriodShort,
  bookPeriodStart,
  bookYearEnd,
  bookYearOf,
  bookYearPeriods,
  bookYearStart,
  bookYearTabs,
  formatBookYear,
  lastClosedBookPeriod,
  parseBookYear,
  previousBookPeriod,
  type BookPeriod,
} from "@/lib/bookYear";
import { periodOptions } from "@/app/[locale]/admin/inkomsten/shared";

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

describe("het boekjaar van Beheer", () => {
  it("loopt van 1 augustus tot en met 31 juli", () => {
    expect(bookYearOf(day("2026-07-31"))).toBe(2025);
    expect(bookYearOf(day("2026-08-01"))).toBe(2026);
    expect(bookYearOf(day("2026-12-31"))).toBe(2026);
    expect(bookYearOf(day("2027-01-01"))).toBe(2026);
    expect(iso(bookYearStart(2026))).toBe("2026-08-01");
    expect(iso(bookYearEnd(2026))).toBe("2027-07-31");
    expect(formatBookYear(2025)).toBe("25-26");
    expect(formatBookYear(2099)).toBe("99-00");
  });

  it("kent geen grens op 15 juli: heel juli hoort bij het jaar ervoor", () => {
    // Zoals "Kasboek 25-26", met regels van 13 en 18 juli 2026 op het tabblad Juli.
    for (const date of ["2026-07-01", "2026-07-13", "2026-07-14", "2026-07-15", "2026-07-18", "2026-07-31"]) {
      expect(bookYearOf(day(date))).toBe(2025);
      expect(bookPeriodOf(day(date))).toEqual({ bookYear: 2025, name: "JULY" });
    }
  });

  it("heeft vijf periodes: Q3, Q4, Q1, Q2 en juli", () => {
    const periods = bookYearPeriods(2026).map((period) => ({
      short: bookPeriodShort(period),
      from: iso(bookPeriodStart(period)),
      to: iso(bookPeriodEnd(period)),
    }));
    expect(periods).toEqual([
      { short: "Q3 2026", from: "2026-08-01", to: "2026-09-30" },
      { short: "Q4 2026", from: "2026-10-01", to: "2026-12-31" },
      { short: "Q1 2027", from: "2027-01-01", to: "2027-03-31" },
      { short: "Q2 2027", from: "2027-04-01", to: "2027-06-30" },
      { short: "Juli 2027", from: "2027-07-01", to: "2027-07-31" },
    ]);
    expect(bookPeriodShort({ bookYear: 2026, name: "JULY" }, false)).toBe("July 2027");
  });

  it("legt de randen van elke periode juist", () => {
    expect(bookPeriodOf(day("2026-07-31"))).toEqual({ bookYear: 2025, name: "JULY" });
    expect(bookPeriodOf(day("2026-08-01"))).toEqual({ bookYear: 2026, name: "Q3" });
    expect(bookPeriodOf(day("2026-09-30"))).toEqual({ bookYear: 2026, name: "Q3" });
    expect(bookPeriodOf(day("2026-10-01"))).toEqual({ bookYear: 2026, name: "Q4" });
    expect(bookPeriodOf(day("2027-01-01"))).toEqual({ bookYear: 2026, name: "Q1" });
    expect(bookPeriodOf(day("2027-06-30"))).toEqual({ bookYear: 2026, name: "Q2" });
    expect(bookPeriodOf(day("2027-07-01"))).toEqual({ bookYear: 2026, name: "JULY" });
  });

  it("gaat terug van Q3 naar juli van het jaar ervoor", () => {
    const q3: BookPeriod = { bookYear: 2026, name: "Q3" };
    expect(previousBookPeriod(q3)).toEqual({ bookYear: 2025, name: "JULY" });
    expect(previousBookPeriod({ bookYear: 2025, name: "JULY" })).toEqual({ bookYear: 2025, name: "Q2" });
    expect(previousBookPeriod({ bookYear: 2026, name: "Q1" })).toEqual({ bookYear: 2026, name: "Q4" });
    expect(lastClosedBookPeriod(day("2026-08-01"))).toEqual({ bookYear: 2025, name: "JULY" });
    expect(lastClosedBookPeriod(day("2026-07-31"))).toEqual({ bookYear: 2025, name: "Q2" });
    expect(bookPeriodEndLabel({ bookYear: 2025, name: "JULY" }, true)).toBe("31 juli");
    expect(bookPeriodEndLabel(q3, false)).toBe("30 September");
  });

  it("herkent een periode enkel aan precies haar maanden", () => {
    expect(bookPeriodFromMonths({ year: 2026, month: 8 }, { year: 2026, month: 9 })).toEqual({ bookYear: 2026, name: "Q3" });
    expect(bookPeriodFromMonths({ year: 2027, month: 7 }, { year: 2027, month: 7 })).toEqual({ bookYear: 2026, name: "JULY" });
    expect(bookPeriodFromMonths({ year: 2026, month: 7 }, { year: 2026, month: 9 })).toBeNull();
    expect(bookPeriodFromMonths({ year: 2026, month: 10 }, { year: 2026, month: 11 })).toBeNull();
    expect(bookPeriodMonths({ bookYear: 2026, name: "Q2" })).toEqual({
      from: { year: 2027, month: 4 },
      to: { year: 2027, month: 6 },
    });
  });

  it("leest ?jaar= en kiest de tabs", () => {
    const today = day("2026-12-09");
    expect(parseBookYear("2025", today)).toBe(2025);
    expect(parseBookYear(undefined, today)).toBe(2026);
    expect(parseBookYear("2032", today)).toBe(2026);
    expect(parseBookYear("1999", today)).toBe(2026);
    expect(parseBookYear("2026.5", today)).toBe(2026);
    // Van het jaar van de startdag tot nu, plus elk jaar met regels, zonder gaten op te vullen naar een tikfout.
    expect(bookYearTabs([], today)).toEqual([2026]);
    expect(bookYearTabs([2026], today, 2025)).toEqual([2026, 2025]);
    expect(bookYearTabs([2019, 2027], today, 2026)).toEqual([2027, 2026, 2019]);
  });
});

describe("de snelkeuze op /admin/inkomsten", () => {
  it("biedt de lopende periode en de vier ervoor, met juli apart", () => {
    expect(periodOptions({ year: 2026, month: 12, day: 9 }, true)).toEqual([
      { from: "2026-10", to: "2026-12", label: "Q4 2026" },
      { from: "2026-08", to: "2026-09", label: "Q3 2026" },
      { from: "2026-07", to: "2026-07", label: "Juli 2026" },
      { from: "2026-04", to: "2026-06", label: "Q2 2026" },
      { from: "2026-01", to: "2026-03", label: "Q1 2026" },
    ]);
  });

  it("staat in juli op juli, en op 1 augustus op Q3", () => {
    expect(periodOptions({ year: 2026, month: 7, day: 31 }, false)[0]).toEqual({ from: "2026-07", to: "2026-07", label: "July 2026" });
    expect(periodOptions({ year: 2026, month: 8, day: 1 }, true).slice(0, 2)).toEqual([
      { from: "2026-08", to: "2026-09", label: "Q3 2026" },
      { from: "2026-07", to: "2026-07", label: "Juli 2026" },
    ]);
  });
});
