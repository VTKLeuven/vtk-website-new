import { describe, expect, it } from "vitest";

/**
 * De haan en de uil van een blokgroep. Wat hier vastligt: een studiedag loopt van
 * 4:00 tot 4:00, het einde van een nacht telt op de avond waarop ze begon, en een
 * geknipte sessie is één keer zitten.
 */

import { birdsOf, studyDayOf, type BirdSession } from "@/lib/app-api/studyBirds";

// December: Brussel is UTC+1.
const at = (day: number, hhmm: string) => new Date(`2026-12-${String(day).padStart(2, "0")}T${hhmm}:00+01:00`);

function sit(userId: string, from: Date, to: Date, buildId: string | null = null): BirdSession {
  return { userId, buildId, startedAt: from, endedAt: to, seconds: Math.round((to.getTime() - from.getTime()) / 1000) };
}

describe("studyDayOf", () => {
  it("rekent voor vier uur nog bij de dag ervoor", () => {
    expect(studyDayOf(at(9, "02:00"))).toEqual({ year: 2026, month: 12, day: 8 });
    expect(studyDayOf(at(9, "03:59"))).toEqual({ year: 2026, month: 12, day: 8 });
    expect(studyDayOf(at(9, "04:00"))).toEqual({ year: 2026, month: 12, day: 9 });
  });
});

describe("birdsOf", () => {
  const now = at(9, "10:00");

  it("telt het einde van een sessie die voor vier uur begon, ook na vier uur", () => {
    const birds = birdsOf(
      [sit("sien", at(8, "20:00"), at(8, "23:58")), sit("jarne", at(9, "02:00"), at(9, "04:50"))],
      now,
    );
    expect(birds.late).toEqual({ userId: "jarne", at: at(9, "04:50").toISOString() });
  });

  it("geeft geen uil voor een sessie die na vier uur begon", () => {
    const birds = birdsOf([sit("sien", at(8, "20:00"), at(8, "23:58")), sit("jarne", at(9, "04:10"), at(9, "05:30"))], now);
    expect(birds.late?.userId).toBe("sien");
  });

  it("houdt de stukken van een geknipte sessie samen", () => {
    const birds = birdsOf(
      [
        sit("sien", at(8, "21:00"), at(8, "23:00")),
        sit("jarne", at(9, "02:00"), at(9, "04:20"), "b1"),
        sit("jarne", at(9, "04:20"), at(9, "05:10"), "b1"),
      ],
      now,
    );
    expect(birds.late).toEqual({ userId: "jarne", at: at(9, "05:10").toISOString() });
    // Het tweede stuk begint om 4:20, maar dat is geen nieuwe dag en dus geen kandidaat-haan.
    expect(birds.early).toBeNull();
  });

  it("maakt pas haan vanaf zes uur", () => {
    const birds = birdsOf([sit("lotte", at(9, "05:30"), at(9, "07:00")), sit("arne", at(9, "07:42"), at(9, "09:00"))], now);
    expect(birds.early).toEqual({ userId: "arne", at: at(9, "07:42").toISOString() });
  });

  it("negeert wie korter dan een kwartier zat", () => {
    const birds = birdsOf([sit("lotte", at(9, "06:01"), at(9, "06:05")), sit("arne", at(9, "08:00"), at(9, "09:00"))], now);
    expect(birds.early?.userId).toBe("arne");
  });

  it("telt een sessie die nog loopt", () => {
    const running = { ...sit("noor", at(9, "08:30"), at(9, "09:00")), endedAt: null };
    const birds = birdsOf([running], at(9, "09:00"));
    expect(birds.early?.userId).toBe("noor");
  });
});

describe("de specht en de zwaluw", () => {
  const now = at(9, "18:00");

  it("geeft de specht aan wie vandaag het langst aan een stuk zat", () => {
    const birds = birdsOf(
      [sit("sien", at(9, "08:00"), at(9, "10:00")), sit("arne", at(9, "13:00"), at(9, "16:30")), sit("arne", at(8, "10:00"), at(8, "18:00"))],
      now,
    );
    expect(birds.long).toEqual({ userId: "arne", at: at(9, "16:30").toISOString(), seconds: 3.5 * 3600 });
  });

  it("geeft de zwaluw aan wie als eerste zijn eigen dagdoel haalde", () => {
    const goals = new Map([
      ["sien", 2 * 3600],
      ["arne", 1 * 3600],
    ]);
    const birds = birdsOf([sit("sien", at(9, "08:00"), at(9, "11:00")), sit("arne", at(9, "09:30"), at(9, "10:45"))], now, goals);
    // Sien haalt haar twee uur om 10:00, Arne zijn uur om 10:30.
    expect(birds.goal).toEqual({ userId: "sien", at: at(9, "10:00").toISOString() });
  });

  it("telt voor het dagdoel ook korte keren mee", () => {
    const goals = new Map([["noor", 20 * 60]]);
    const birds = birdsOf([sit("noor", at(9, "08:00"), at(9, "08:10")), sit("noor", at(9, "09:00"), at(9, "09:20"))], now, goals);
    expect(birds.goal).toEqual({ userId: "noor", at: at(9, "09:10").toISOString() });
  });

  it("laat de zwaluw weg zonder doelen", () => {
    expect(birdsOf([sit("noor", at(9, "08:00"), at(9, "12:00"))], now).goal).toBeUndefined();
  });
});
