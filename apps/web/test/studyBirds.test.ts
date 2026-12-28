import { describe, expect, it, vi } from "vitest";

/**
 * De haan en de uil van een blokgroep. Wat hier vastligt: een studiedag loopt van
 * 4:00 tot 4:00, het einde van een nacht telt op de avond waarop ze begon, en een
 * geknipte sessie is één keer zitten.
 */

vi.mock("@vtk/db", () => ({ prisma: {} }));

import type { StudySessionRow } from "@/lib/app-api/study";
import { birdDayBounds, birdsOf, birdsOnDay, studyDayOf, type BirdSession } from "@/lib/app-api/studyBirds";

// December: Brussel is UTC+1.
const at = (day: number, hhmm: string) => new Date(`2026-12-${String(day).padStart(2, "0")}T${hhmm}:00+01:00`);

function sit(userId: string, from: Date, to: Date, buildId: string | null = null): BirdSession {
  const seconds = Math.round((to.getTime() - from.getTime()) / 1000);
  return { userId, buildId, startedAt: from, endedAt: to, seconds, row: rowOf(userId, from, to, buildId, seconds) };
}

function rowOf(userId: string, from: Date, to: Date, buildId: string | null, seconds: number): StudySessionRow {
  return {
    id: `${userId}:${from.toISOString()}`,
    userId,
    buildId,
    subject: null,
    subjectHidden: false,
    startedAt: from,
    endedAt: to,
    pausedAt: null,
    pausedSeconds: 0,
    pauses: [],
    lastSeenAt: to,
    seconds,
    locked: false,
    focusSeconds: null,
    breakSeconds: null,
    cycleOffset: 0,
    cycleSkip: 0,
    landmark: null,
  };
}

/** Een keer met een pauze erin. */
function sitWithPause(userId: string, from: Date, to: Date, pause: [Date, Date], buildId: string | null = null): BirdSession {
  const paused = (pause[1].getTime() - pause[0].getTime()) / 1000;
  const whole = sit(userId, from, to, buildId);
  const seconds = whole.seconds - paused;
  return {
    ...whole,
    seconds,
    row: { ...whole.row, seconds, pausedSeconds: paused, pauses: [[pause[0].getTime(), pause[1].getTime()]] },
  };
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

  it("telt enkel het langste stuk tussen twee pauzes, niet het hele gebouw", () => {
    // Acht uur gebouwd met drie uur pauze: vijf uur voor de pauze, drie erna.
    const late = at(9, "20:00");
    const paused = sitWithPause("arne", at(9, "07:00"), at(9, "18:00"), [at(9, "12:00"), at(9, "15:00")], "b1");
    expect(paused.seconds).toBe(8 * 3600);
    expect(birdsOf([paused], late).long).toEqual({ userId: "arne", at: at(9, "12:00").toISOString(), seconds: 5 * 3600 });
    // Wie zes uur zonder pauze zat, wint dus van acht uur met een pauze.
    const straight = sit("sien", at(9, "08:00"), at(9, "14:00"));
    expect(birdsOf([paused, straight], late).long).toEqual({ userId: "sien", at: at(9, "14:00").toISOString(), seconds: 6 * 3600 });
  });

  it("laat het stuk doorlopen over een wissel van het slot en een nieuw gebouw heen", () => {
    const sessions = [
      sit("noor", at(9, "10:32"), at(9, "11:00"), "b2"),
      sit("noor", at(9, "09:30"), at(9, "10:30"), "b1"),
      sit("noor", at(9, "09:00"), at(9, "09:30"), "b1"),
    ];
    expect(birdsOf(sessions, now).long).toEqual({ userId: "noor", at: at(9, "11:00").toISOString(), seconds: 118 * 60 });
  });

  it("geeft geen specht voor een stuk korter dan een kwartier", () => {
    const short = sitWithPause("noor", at(9, "09:00"), at(9, "09:30"), [at(9, "09:10"), at(9, "09:20")]);
    expect(birdsOf([short], now).long).toBeNull();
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

describe("birdsOnDay: de vogels van een vorige dag", () => {
  const now = at(10, "12:00");
  const day = (value: number) => ({ year: 2026, month: 12, day: value });
  const sessions = [
    // Acht december: Sien vroeg, Jarne tot diep in de nacht.
    sit("sien", at(8, "07:00"), at(8, "09:00")),
    sit("jarne", at(9, "02:00"), at(9, "04:50")),
    // Negen december: Arne vroeg en lang, Lotte het laatst.
    sit("arne", at(9, "06:30"), at(9, "11:30")),
    sit("lotte", at(9, "20:00"), at(9, "23:30")),
    // Vandaag.
    sit("noor", at(10, "06:05"), at(10, "11:55")),
  ];

  it("kijkt enkel naar die dag, met de uil van die dag zelf", () => {
    const goals = new Map([
      ["arne", 3600],
      ["lotte", 3600],
    ]);
    expect(birdsOnDay(sessions, day(9), now, goals)).toEqual({
      early: { userId: "arne", at: at(9, "06:30").toISOString() },
      late: { userId: "lotte", at: at(9, "23:30").toISOString() },
      long: { userId: "arne", at: at(9, "11:30").toISOString(), seconds: 5 * 3600 },
      goal: { userId: "arne", at: at(9, "07:30").toISOString() },
    });
    const before = birdsOnDay(sessions, day(8), now);
    expect(before.early?.userId).toBe("sien");
    expect(before.late).toEqual({ userId: "jarne", at: at(9, "04:50").toISOString() });
  });

  it("geeft nog geen uil zolang die studiedag loopt", () => {
    const evening = [sit("lotte", at(9, "20:00"), at(9, "23:30"))];
    expect(birdsOnDay(evening, day(9), at(10, "01:00")).late).toBeNull();
    expect(birdsOnDay(evening, day(9), at(10, "04:00")).late?.userId).toBe("lotte");
  });

  it("is leeg op een dag zonder studeren", () => {
    expect(birdsOnDay(sessions, day(6), now, new Map())).toEqual({ early: null, late: null, long: null, goal: null });
  });

  it("haalt ook het stuk van na vier uur op", () => {
    const { gte, lt } = birdDayBounds(day(8));
    expect(gte).toEqual(at(7, "19:00"));
    expect(lt).toEqual(at(9, "13:00"));
  });
});
