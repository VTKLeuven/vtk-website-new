import { describe, expect, it } from "vitest";
import { brusselsWallClockMinutes } from "@/lib/brussels";
import { payconiqPayoutDay } from "@/lib/inkomsten/bank";
import { parseIncomeExport } from "@/lib/inkomsten/parse";

const at = (year: number, month: number, day: number, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return brusselsWallClockMinutes({ year, month, day }, h * 60 + m).toISOString();
};

describe("een uur op de Brusselse klok als moment", () => {
  it("klopt buiten een klokwissel", () => {
    expect(at(2026, 7, 1, "12:00")).toBe("2026-07-01T10:00:00.000Z");
    expect(at(2026, 1, 15, "23:59")).toBe("2026-01-15T22:59:00.000Z");
  });

  it("klopt tussen 01:00 en 02:00 in de nacht dat de klok vooruit gaat (29 maart 2026)", () => {
    expect(at(2026, 3, 29, "00:30")).toBe("2026-03-28T23:30:00.000Z");
    // Nog wintertijd: de wissel valt pas om 01:00 UTC, 03:00 op de klok.
    expect(at(2026, 3, 29, "01:30")).toBe("2026-03-29T00:30:00.000Z");
    expect(at(2026, 3, 29, "03:30")).toBe("2026-03-29T01:30:00.000Z");
  });

  it("klopt tussen 01:00 en 02:00 in de nacht dat de klok terug gaat (25 oktober 2026)", () => {
    // Nog zomertijd: 01:30 is 23:30 UTC de dag ervoor.
    expect(at(2026, 10, 25, "01:30")).toBe("2026-10-24T23:30:00.000Z");
    // 02:30 bestaat twee keer; het is het tweede.
    expect(at(2026, 10, 25, "02:30")).toBe("2026-10-25T01:30:00.000Z");
    expect(at(2026, 10, 25, "03:30")).toBe("2026-10-25T02:30:00.000Z");
  });

  it("legt een Payconiq-betaling om 01:30 in die nachten op de juiste dag van Payconiq", () => {
    const parsed = parseIncomeExport(
      [
        "id;date;time;amount;status;type;description;reference;shop_name;bulk_id",
        "tx1;29/03/2026;01:30:00;2.00;SUCCEEDED;CREDIT;;;Sticker;",
        "tx2;25/10/2026;01:30:00;3.00;SUCCEEDED;CREDIT;;;Sticker;",
      ].join("\n"),
    );
    if (!parsed.ok) throw new Error(parsed.error);
    // Met sluitingsuur 00:00 UTC: de eerste valt na middernacht UTC, de tweede ervoor.
    expect(parsed.rows.map((row) => payconiqPayoutDay(row.occurredAt, 0))).toEqual(["2026-03-29", "2026-10-24"]);
  });
});
