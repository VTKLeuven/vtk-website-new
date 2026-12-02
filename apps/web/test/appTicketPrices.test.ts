import { describe, expect, it } from "vitest";
import type { PublicTicketType } from "@/components/ticketing/public/types";
import { appFromPriceCents, appTicketPrices } from "@/lib/app-api/ticketPrices";

const now = new Date("2026-12-02T17:00:00Z");
const type: PublicTicketType = {
  id: "bier",
  name: "Bierticket",
  priceCents: 1700,
  memberPriceCents: null,
  honoraryPriceCents: null,
  available: 3,
  memberAvailable: null,
  active: true,
};

describe("appTicketPrices", () => {
  it("geeft een niet-lid enkel de gewone prijs", () => {
    expect(appTicketPrices(type, null, now)).toEqual([
      { kind: "REGULAR", priceCents: 1700, available: 3, opensAt: null },
    ]);
    expect(appFromPriceCents([type])).toBe(1700);
  });

  it("zet de ledenprijs vooraan, met haar eigen plaatsen", () => {
    const member = { ...type, memberPriceCents: 1500, memberAvailable: 40 };
    expect(appTicketPrices(member, null, now)).toEqual([
      { kind: "MEMBER", priceCents: 1500, available: 40, opensAt: null },
      { kind: "REGULAR", priceCents: 1700, available: 3, opensAt: null },
    ]);
    expect(appFromPriceCents([member])).toBe(1500);
  });

  it("houdt de gewone prijs dicht tot de start voor niet-leden", () => {
    const later = {
      ...type,
      memberPriceCents: 1500,
      memberAvailable: 40,
      salesStart: "2026-12-01T12:00:00Z",
      nonMemberSalesStart: "2026-12-03T12:00:00Z",
    };
    expect(appTicketPrices(later, null, now).map((price) => price.opensAt)).toEqual([
      null,
      "2026-12-03T12:00:00.000Z",
    ]);
  });

  it("gaat nooit vroeger open dan het event", () => {
    expect(appTicketPrices(type, "2026-12-03T19:00:00Z", now)[0].opensAt).toBe("2026-12-03T19:00:00.000Z");
  });

  it("geeft een erelid zijn prijs, ook wanneer die nul is", () => {
    const honorary = { ...type, honoraryPriceCents: 0, memberAvailable: 12 };
    expect(appTicketPrices(honorary, null, now)[0]).toEqual({
      kind: "HONORARY",
      priceCents: 0,
      available: 12,
      opensAt: null,
    });
    expect(appFromPriceCents([honorary])).toBe(0);
  });

  it("geeft null zonder types", () => {
    expect(appFromPriceCents([])).toBeNull();
  });
});
