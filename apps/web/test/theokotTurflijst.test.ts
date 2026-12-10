import { describe, expect, it } from "vitest";
import {
  buildMeetingOnlyTurfRows,
  buildSessionTurfRows,
  buildTurfDrinks,
  countUniqueTurfDays,
  isTheokotMeetingSandwich,
  mergeTurfDays,
  selectTurfDay,
  turfDayOptionLabel,
  type TurfMeetingReservationInput,
} from "@/lib/theokotTurflijst";

describe("mergeTurfDays & selectTurfDay", () => {
  it("voegt verkoopdagen en vergaderingsdagen samen zonder dubbele dagen, nieuwste eerst", () => {
    const days = mergeTurfDays(
      [
        { id: "s-mon", date: new Date("2026-12-14T00:00:00+01:00") },
        { id: "s-thu", date: new Date("2026-12-10T00:00:00+01:00") },
      ],
      [
        // Zelfde dag als donderdagsessie
        { startsAt: new Date("2026-12-10T12:40:00+01:00"), kind: "BUREAU" },
        // Vrijdag zonder verkoopsessie: enkel grocomeet
        { startsAt: new Date("2026-12-11T12:45:00+01:00"), kind: "GROCOMEET" },
        // Volgende vrijdag zonder verkoopsessie: zowel bureau als grocomeet
        { startsAt: new Date("2026-12-18T12:40:00+01:00"), kind: "BUREAU" },
        { startsAt: new Date("2026-12-18T12:45:00+01:00"), kind: "GROCOMEET" },
      ],
    );

    expect(days.map((d) => ({ ymd: d.ymd, sessionId: d.sessionId, kinds: d.meetingKinds }))).toEqual([
      { ymd: "2026-12-18", sessionId: null, kinds: ["GROCOMEET", "BUREAU"] },
      { ymd: "2026-12-14", sessionId: "s-mon", kinds: [] },
      { ymd: "2026-12-11", sessionId: null, kinds: ["GROCOMEET"] },
      { ymd: "2026-12-10", sessionId: "s-thu", kinds: ["BUREAU"] },
    ]);
  });

  it("kiest zonder parameter de eerstvolgende dag vanaf vandaag, ook als dat enkel een grocomeet is", () => {
    const days = mergeTurfDays(
      [
        { id: "s-mon", date: new Date("2026-12-14T00:00:00+01:00") },
        { id: "s-thu", date: new Date("2026-12-10T00:00:00+01:00") },
      ],
      [{ startsAt: new Date("2026-12-11T12:45:00+01:00"), kind: "GROCOMEET" }],
    );

    // Op vrijdagochtend 11 december opent meteen de grocomeet van vandaag.
    expect(selectTurfDay(days, undefined, "2026-12-11")?.ymd).toBe("2026-12-11");
    // Een expliciete ?date= heeft altijd voorrang.
    expect(selectTurfDay(days, "2026-12-10", "2026-12-11")?.ymd).toBe("2026-12-10");
    // Zonder toekomstige dagen opent de laatste voorbije dag.
    expect(selectTurfDay(days, undefined, "2026-12-20")?.ymd).toBe("2026-12-14");
  });

  it("telt oudere dagen uniek over sessies en vergaderingen heen", () => {
    expect(
      countUniqueTurfDays(
        [new Date("2026-09-10T00:00:00+02:00"), new Date("2026-09-11T00:00:00+02:00")],
        [
          new Date("2026-09-11T12:45:00+02:00"), // zelfde dag als sessie
          new Date("2026-09-18T12:45:00+02:00"), // dag zonder sessie
        ],
      ),
    ).toBe(3);
  });

  it("duidt in de dagkiezer aan wanneer er enkel een vergadering is", () => {
    expect(
      turfDayOptionLabel("vrijdag 11 december 2026", { sessionId: "s1", meetingKinds: ["GROCOMEET"] }, true),
    ).toBe("vrijdag 11 december 2026");

    expect(
      turfDayOptionLabel("vrijdag 11 december 2026", { sessionId: null, meetingKinds: ["GROCOMEET"] }, true),
    ).toBe("vrijdag 11 december 2026 (enkel Grocomeet)");

    expect(
      turfDayOptionLabel(
        "Friday 18 December 2026",
        { sessionId: null, meetingKinds: ["BUREAU", "GROCOMEET"] },
        false,
      ),
    ).toBe("Friday 18 December 2026 (Grocomeet & VTK Bureau only)");
  });
});

describe("buildMeetingOnlyTurfRows", () => {
  const products = [
    { id: "p-kaas", nameNl: "Smos kaas", order: 1 },
    { id: "p-kip", nameNl: "Kip curry", order: 2 },
  ];

  const makeReservation = (
    overrides: Partial<TurfMeetingReservationInput> = {},
  ): TurfMeetingReservationInput => ({
    sessionItemId: null,
    productId: "p-kaas",
    itemNameNl: "Smos kaas",
    itemNameEn: "Cheese club",
    external: false,
    drinkName: null,
    meeting: { kind: "GROCOMEET", useTheokot: true },
    ...overrides,
  });

  it("groepeert broodjes op canonieke naam, sorteert volgens de catalogus en scheidt GM van Bureau", () => {
    const rows = buildMeetingOnlyTurfRows({
      products,
      nl: true,
      reservations: [
        makeReservation({ productId: "p-kip", itemNameNl: "Kip curry", itemNameEn: "Chicken curry" }),
        makeReservation({ productId: "p-kaas", itemNameNl: "Smos kaas" }),
        makeReservation({ productId: null, itemNameNl: "  smos   kaas ", meeting: { kind: "BUREAU", useTheokot: true } }),
        makeReservation({ productId: null, itemNameNl: "Broodje zalm", itemNameEn: "Salmon" }),
        // Uit te sluiten: eigen aanbod, extern big bureau, en enkel drankje
        makeReservation({
          productId: null,
          itemNameNl: "Lasagne",
          meeting: { kind: "GROCOMEET", useTheokot: false },
        }),
        makeReservation({
          productId: "p-kaas",
          itemNameNl: "Smos kaas",
          external: true,
          meeting: { kind: "BUREAU", useTheokot: true },
        }),
        makeReservation({
          productId: null,
          itemNameNl: null,
          itemNameEn: null,
          drinkName: "Cola",
        }),
      ],
    });

    expect(rows).toEqual([
      { id: "meeting:smos kaas", name: "Smos kaas", students: 0, grocomeet: 1, bureau: 1 },
      { id: "meeting:kip curry", name: "Kip curry", students: 0, grocomeet: 1, bureau: 0 },
      { id: "meeting:broodje zalm", name: "Broodje zalm", students: 0, grocomeet: 1, bureau: 0 },
    ]);
  });

  it("gebruikt de Engelse naam wanneer nl=false, met fallback op NL", () => {
    const rows = buildMeetingOnlyTurfRows({
      products,
      nl: false,
      reservations: [
        makeReservation({ productId: "p-kaas", itemNameNl: "Smos kaas", itemNameEn: "Cheese club" }),
        makeReservation({ productId: "p-kip", itemNameNl: "Kip curry", itemNameEn: null }),
      ],
    });

    expect(rows.map((r) => r.name)).toEqual(["Cheese club", "Kip curry"]);
  });
});

describe("buildSessionTurfRows & buildTurfDrinks", () => {
  it("telt studenten, groco-bestellingen en vergaderingsreservaties samen en negeert extern / eigen aanbod", () => {
    const rows = buildSessionTurfRows({
      nl: true,
      sessionItems: [
        { id: "si-1", nameNl: "Smos kaas", nameEn: "Cheese club", order: 1 },
        { id: "si-2", nameNl: "Kip curry", nameEn: "Chicken curry", order: 2 },
      ],
      studentCounts: new Map([["si-1", 10]]),
      grocoOrderCounts: new Map([["si-2", 2]]),
      reservations: [
        {
          sessionItemId: "si-1",
          productId: "p1",
          itemNameNl: "Smos kaas",
          itemNameEn: null,
          external: false,
          drinkName: "Cola",
          meeting: { kind: "GROCOMEET", useTheokot: true },
        },
        {
          sessionItemId: "si-1",
          productId: "p1",
          itemNameNl: "Smos kaas",
          itemNameEn: null,
          external: false,
          drinkName: "Fanta",
          meeting: { kind: "BUREAU", useTheokot: true },
        },
        // Extern big-bureaubroodje: niet op turflijst, drankje wel
        {
          sessionItemId: null,
          productId: "p1",
          itemNameNl: "Smos kaas",
          itemNameEn: null,
          external: true,
          drinkName: "Cola",
          meeting: { kind: "BUREAU", useTheokot: true },
        },
        // Eigen aanbod: niet op turflijst, drankje wel
        {
          sessionItemId: null,
          productId: null,
          itemNameNl: "Lasagne",
          itemNameEn: null,
          external: false,
          drinkName: "Cola",
          meeting: { kind: "GROCOMEET", useTheokot: false },
        },
      ],
    });

    expect(rows).toEqual([
      { id: "si-1", name: "Smos kaas", students: 10, grocomeet: 1, bureau: 1 },
      { id: "si-2", name: "Kip curry", students: 0, grocomeet: 2, bureau: 0 },
    ]);

    expect(
      isTheokotMeetingSandwich({
        itemNameNl: "Lasagne",
        external: false,
        meeting: { kind: "GROCOMEET", useTheokot: false },
      }),
    ).toBe(false);
  });

  it("groepeert drankjes per vergadering, aflopend op aantal en alfabetisch", () => {
    const drinks = buildTurfDrinks([
      { drinkName: "Fanta", meeting: { kind: "GROCOMEET", useTheokot: true } },
      { drinkName: "Cola", meeting: { kind: "GROCOMEET", useTheokot: true } },
      { drinkName: "Cola", meeting: { kind: "GROCOMEET", useTheokot: false } },
      { drinkName: "Sprite", meeting: { kind: "BUREAU", useTheokot: true } },
      { drinkName: null, meeting: { kind: "BUREAU", useTheokot: true } },
    ]);

    expect(drinks).toEqual([
      {
        kind: "GROCOMEET",
        label: "Grocomeet",
        drinks: [
          { name: "Cola", count: 2 },
          { name: "Fanta", count: 1 },
        ],
      },
      {
        kind: "BUREAU",
        label: "VTK Bureau",
        drinks: [{ name: "Sprite", count: 1 }],
      },
    ]);
  });
});
