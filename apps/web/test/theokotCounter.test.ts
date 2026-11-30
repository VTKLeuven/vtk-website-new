import { describe, expect, it } from "vitest";

import {
  COUNTER_LABEL_DEFAULT,
  COUNTER_LABEL_MAX,
  counterDeviceAuditName,
  counterRecordedBy,
  isRecordedBy,
  normalizeCounterLabel,
  type CounterActor,
} from "@/lib/theokotCounter";

const theokotter: CounterActor = { kind: "user", userId: "u1", name: "Theokotter", manage: true };
const andereTheokotter: CounterActor = { kind: "user", userId: "u2", name: "Andere", manage: false };
const baliePc: CounterActor = { kind: "device", deviceId: "d1", label: "Pc in de Theokot" };
const anderePc: CounterActor = { kind: "device", deviceId: "d2", label: "Laptop" };

describe("counterRecordedBy", () => {
  it("zet een account of een pc, nooit allebei", () => {
    expect(counterRecordedBy(theokotter)).toEqual({ userId: "u1", deviceId: null });
    expect(counterRecordedBy(baliePc)).toEqual({ userId: null, deviceId: "d1" });
  });
});

describe("isRecordedBy", () => {
  it("laat een account enkel zijn eigen afhaling terugdraaien", () => {
    expect(isRecordedBy(counterRecordedBy(theokotter), theokotter)).toBe(true);
    expect(isRecordedBy(counterRecordedBy(theokotter), andereTheokotter)).toBe(false);
  });

  it("laat de balie-pc enkel terugdraaien wat de pc zelf registreerde", () => {
    expect(isRecordedBy(counterRecordedBy(baliePc), baliePc)).toBe(true);
    expect(isRecordedBy(counterRecordedBy(baliePc), anderePc)).toBe(false);
    // Wat een ingelogde Theokotter op de pc deed, is niet van de pc.
    expect(isRecordedBy(counterRecordedBy(theokotter), baliePc)).toBe(false);
    // En omgekeerd: een account neemt de afhalingen van de pc niet over.
    expect(isRecordedBy(counterRecordedBy(baliePc), theokotter)).toBe(false);
  });

  it("geeft niemand een afhaling zonder registratie (van vóór de balie-pc of al teruggedraaid)", () => {
    const none = { userId: null, deviceId: null };
    expect(isRecordedBy(none, theokotter)).toBe(false);
    expect(isRecordedBy(none, baliePc)).toBe(false);
  });
});

describe("normalizeCounterLabel", () => {
  it("valt terug op de standaardnaam", () => {
    expect(normalizeCounterLabel("")).toBe(COUNTER_LABEL_DEFAULT);
    expect(normalizeCounterLabel("   ")).toBe(COUNTER_LABEL_DEFAULT);
    expect(normalizeCounterLabel(null)).toBe(COUNTER_LABEL_DEFAULT);
  });

  it("trimt en knipt af op de maximale lengte", () => {
    expect(normalizeCounterLabel("  Pc   aan de   toog ")).toBe("Pc aan de toog");
    expect(normalizeCounterLabel("x".repeat(200))).toHaveLength(COUNTER_LABEL_MAX);
  });
});

describe("counterDeviceAuditName", () => {
  it("zegt in de auditlog dat het om een pc gaat, niet om een lid", () => {
    expect(counterDeviceAuditName("Pc in de Theokot")).toBe("Balie-pc: Pc in de Theokot");
  });
});
