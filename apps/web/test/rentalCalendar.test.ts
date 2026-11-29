import { describe, expect, it } from "vitest";
import {
  buildRentalTimeSegments,
  coveredDays,
  dayPartLabel,
  groupByDay,
  monthCells,
} from "@/components/theokot/rentalGrid";
import type { RentalView } from "@/app/[locale]/admin/theokot/verhuur/types";

function mockRental(overrides: Partial<RentalView> = {}): RentalView {
  return {
    id: "rental-1",
    day: "2026-10-07",
    minutes: 18 * 60,
    endMinutes: 26 * 60, // 02:00 next day
    multiDay: false,
    dateInput: "2026-10-07",
    endDateInput: "",
    startInput: "18:00",
    endInput: "02:00",
    dateLabel: "woensdag 7 oktober 2026",
    dayLabel: "wo 7 okt",
    timeLabel: "18:00 – 02:00",
    status: "APPROVED",
    deposit: "TRANSFER",
    contract: "NVT",
    keyStatus: "PENDING",
    renterType: "INTERNAL",
    depositChoice: "TRANSFER",
    responsibleName: "Yana Possemiers",
    email: "yana@example.com",
    phone: "0499123456",
    purpose: "[Biomedix] Sportavond",
    purposePublic: false,
    attendees: 30,
    remarks: null,
    extraAnswers: [],
    internalNote: null,
    decisionNote: null,
    locale: "nl",
    decidedAtLabel: null,
    decidedByName: null,
    decidedViaMail: false,
    requesterNotifiedAtLabel: null,
    createdAtLabel: "7 okt 2026",
    clashes: [],
    messages: [],
    mailVars: {},
    ...overrides,
  };
}

describe("buildRentalTimeSegments", () => {
  it("splitst een overnacht-verhuur in een avond- en ochtenddeel", () => {
    const rental = mockRental({
      id: "overnight-1",
      day: "2026-10-07",
      minutes: 18 * 60, // 18:00
      endMinutes: 26 * 60, // 02:00 next day
    });

    const segments = buildRentalTimeSegments([rental]);

    const day1 = segments.get("2026-10-07");
    expect(day1).toBeDefined();
    expect(day1).toHaveLength(1);
    expect(day1![0]).toMatchObject({
      key: "overnight-1-start",
      day: "2026-10-07",
      minutes: 1080,
      endMinutes: 1440,
      isContinuation: false,
      item: rental,
    });

    const day2 = segments.get("2026-10-08");
    expect(day2).toBeDefined();
    expect(day2).toHaveLength(1);
    expect(day2![0]).toMatchObject({
      key: "overnight-1-cont",
      day: "2026-10-08",
      minutes: 0,
      endMinutes: 120, // 02:00
      isContinuation: true,
      item: rental,
    });
  });

  it("behoudt een gewone dagverhuur als enkel blok op dezelfde dag", () => {
    const rental = mockRental({
      id: "day-1",
      day: "2026-10-07",
      minutes: 14 * 60,
      endMinutes: 18 * 60,
    });

    const segments = buildRentalTimeSegments([rental]);

    const day1 = segments.get("2026-10-07");
    expect(day1).toHaveLength(1);
    expect(day1![0]).toMatchObject({
      key: "day-1-start",
      day: "2026-10-07",
      minutes: 840,
      endMinutes: 1080,
      isContinuation: false,
    });

    expect(segments.has("2026-10-08")).toBe(false);
  });

  it("splitst niet wanneer een verhuur exact om middernacht eindigt", () => {
    const rental = mockRental({
      id: "midnight-1",
      day: "2026-10-07",
      minutes: 20 * 60,
      endMinutes: 24 * 60,
    });

    const segments = buildRentalTimeSegments([rental]);

    const day1 = segments.get("2026-10-07");
    expect(day1).toHaveLength(1);
    expect(day1![0]).toMatchObject({
      minutes: 1200,
      endMinutes: 1440,
      isContinuation: false,
    });
    expect(segments.has("2026-10-08")).toBe(false);
  });

  it("schuift correct door over de maandgrens heen", () => {
    const rental = mockRental({
      id: "month-boundary",
      day: "2026-10-31",
      minutes: 21 * 60,
      endMinutes: 27 * 60, // 03:00 volgende ochtend
    });

    const segments = buildRentalTimeSegments([rental]);

    expect(segments.get("2026-10-31")![0].endMinutes).toBe(1440);
    const nov1 = segments.get("2026-11-01");
    expect(nov1).toBeDefined();
    expect(nov1![0]).toMatchObject({
      day: "2026-11-01",
      minutes: 0,
      endMinutes: 180,
      isContinuation: true,
    });
  });
});

describe("een verhuur over meerdere dagen", () => {
  // Cudi, 30 januari 09:00 tot 1 februari 18:00: drie kalenderdagen.
  const cudi = mockRental({
    id: "cudi",
    day: "2027-01-30",
    minutes: 9 * 60,
    endMinutes: 2 * 24 * 60 + 18 * 60,
    multiDay: true,
  });

  it("deelt het tijdrooster op in een eerste dag, volle dagen en een laatste dag", () => {
    const segments = buildRentalTimeSegments([cudi]);
    expect(segments.get("2027-01-30")![0]).toMatchObject({
      key: "cudi-start",
      minutes: 9 * 60,
      endMinutes: 24 * 60,
      part: "first",
      isContinuation: false,
    });
    expect(segments.get("2027-01-31")![0]).toMatchObject({
      key: "cudi-cont",
      minutes: 0,
      endMinutes: 24 * 60,
      part: "middle",
      isContinuation: true,
    });
    expect(segments.get("2027-02-01")![0]).toMatchObject({
      key: "cudi-cont-2",
      minutes: 0,
      endMinutes: 18 * 60,
      part: "last",
    });
    expect(segments.has("2027-02-02")).toBe(false);
  });

  it("staat in het maandraster op elke dag die ze raakt", () => {
    const byDay = groupByDay([cudi]);
    expect([...byDay.keys()]).toEqual(["2027-01-30", "2027-01-31", "2027-02-01"]);
    expect(byDay.get("2027-01-30")![0]!.part).toBe("first");
    expect(byDay.get("2027-01-31")![0]!.part).toBe("middle");
    expect(byDay.get("2027-02-01")![0]!.part).toBe("last");
  });

  it("zet een avond na middernacht enkel op de dag waarop ze begint", () => {
    // Zo stond het altijd: een fuif van zaterdag hoort bij zaterdag, ook al
    // stopt ze zondag om 02:00. In het tijdrooster loopt ze wel door.
    const evening = mockRental({ id: "fuif" });
    expect([...groupByDay([evening]).keys()]).toEqual(["2026-10-07"]);
    expect(groupByDay([evening]).get("2026-10-07")![0]!.part).toBe("whole");
    expect(buildRentalTimeSegments([evening]).get("2026-10-08")![0]!.part).toBe("last");
  });

  it("zet een verhuur die om middernacht stopt niet op de dag erna", () => {
    expect(coveredDays({ id: "x", day: "2027-01-30", minutes: 9 * 60, endMinutes: 2 * 24 * 60 })).toEqual([
      "2027-01-30",
      "2027-01-31",
    ]);
  });

  it("toont per dag wat er van de verhuur op die dag valt", () => {
    expect(dayPartLabel("first", cudi, true)).toBe("vanaf 09:00");
    expect(dayPartLabel("middle", cudi, true)).toBe("hele dag");
    expect(dayPartLabel("last", cudi, true)).toBe("tot 18:00");
    expect(dayPartLabel("last", cudi, false)).toBe("until 18:00");
    expect(dayPartLabel("whole", cudi, true)).toBeNull();
  });
});

describe("monthCells", () => {
  it("tekent geen rij die volledig in de volgende maand valt", () => {
    // Oktober 2026 begint op een donderdag en telt 31 dagen: drie dagen van
    // september plus 31 is 34, dus vijf rijen. De zesde rij stond vroeger leeg
    // onderaan de kalender.
    const cells = monthCells(new Date(2026, 9, 1));
    expect(cells).toHaveLength(35);
    expect(cells[0]).toEqual(new Date(2026, 8, 28));
    expect(cells.at(-1)).toEqual(new Date(2026, 10, 1));
  });

  it("neemt een zesde rij wanneer de maand ze nodig heeft", () => {
    // Augustus 2026 begint op een zaterdag: vijf dagen aanloop plus 31 is 36.
    expect(monthCells(new Date(2026, 7, 1))).toHaveLength(42);
  });

  it("houdt het op vier rijen bij een februari die op maandag begint", () => {
    expect(monthCells(new Date(2027, 1, 1))).toHaveLength(28);
  });

  it("begint elke rij op een maandag", () => {
    for (const month of [0, 1, 4, 7, 9, 11]) {
      const cells = monthCells(new Date(2026, month, 1));
      expect(cells[0]!.getDay()).toBe(1);
      expect(cells.length % 7).toBe(0);
    }
  });
});
