import { describe, expect, it, vi } from "vitest";

/**
 * Studietijd meten.
 *
 * Wat hier vastligt is het rekenwerk waar niemand een fout in ziet tot de
 * ranglijst niet meer klopt: wat een sessie waard is wanneer het levensteken
 * wegblijft, wat een pauze kost, en welke dag een sessie toebehoort. De
 * databankkant (groepen aanmaken, erin en eruit) hangt aan Prisma en wordt hier
 * niet nagebouwd; enkel het normaliseren van een code staat erbij, want dat is de
 * plek waar iemand anders' groep binnen handbereik ligt.
 */

const findFirst = vi.hoisted(() => vi.fn());
vi.mock("@vtk/db", () => ({ prisma: { studySession: { findFirst } } }));

import {
  STUDY_AWAY_SECONDS,
  STUDY_FINISH_GRACE_SECONDS,
  STUDY_MAX_SECONDS,
  actionApplies,
  actionMoment,
  awaitsAnswer,
  clipSession,
  closesAt,
  countsOnBoard,
  isLive,
  lockChangePoint,
  netSeconds,
  secondsWithin,
  streakFrom,
  studyLockRequiredFrom,
  totalsPerDay,
  weekStart,
  type StudySessionRow,
} from "@/lib/app-api/study";
import { normaliseCode } from "@/lib/app-api/studyGroups";
import { studyPeriod } from "@/lib/app-api/studyPeriods";

const NOW = new Date("2026-08-25T12:00:00.000Z");

function session(overrides: Partial<StudySessionRow> = {}): StudySessionRow {
  return {
    id: "s1",
    userId: "u1",
    subject: null,
    subjectHidden: false,
    startedAt: new Date("2026-08-25T10:00:00.000Z"),
    endedAt: null,
    pausedAt: null,
    pausedSeconds: 0,
    lastSeenAt: NOW,
    seconds: null,
    locked: false,
    buildId: null,
    focusSeconds: null,
    breakSeconds: null,
    cycleOffset: 0,
    cycleSkip: 0,
    landmark: null,
    ...overrides,
  };
}

describe("de apps op slot", () => {
  const from = new Date("2026-08-25T09:00:00.000Z");

  it("telt alles in de ranglijst zolang er geen datum staat", () => {
    expect(studyLockRequiredFrom("")).toBeNull();
    expect(studyLockRequiredFrom("geen datum")).toBeNull();
    expect(countsOnBoard(session(), null)).toBe(true);
  });

  it("telt na de datum enkel met slot, en laat wat ervoor begon staan", () => {
    expect(countsOnBoard(session(), from)).toBe(false);
    expect(countsOnBoard(session({ locked: true }), from)).toBe(true);
    expect(countsOnBoard(session({ startedAt: new Date("2026-08-24T10:00:00.000Z") }), from)).toBe(true);
  });

  it("geeft geen marge op een pauze: daar is het slot eraf", () => {
    const paused = session({ locked: true, pausedAt: new Date("2026-08-25T11:59:30.000Z") });
    expect(netSeconds(paused, NOW)).toBe(2 * 60 * 60 - 30);
  });

  it("knipt nooit voor het laatste levensteken en nooit in de toekomst", () => {
    const running = session({ locked: true, lastSeenAt: new Date("2026-08-25T11:00:00.000Z") });
    const at = (iso: string) => lockChangePoint(running, new Date(iso), NOW).toISOString();
    expect(at("2026-08-25T10:30:00.000Z")).toBe("2026-08-25T11:00:00.000Z");
    expect(at("2026-08-25T11:30:00.000Z")).toBe("2026-08-25T11:30:00.000Z");
    expect(at("2026-08-25T13:00:00.000Z")).toBe(NOW.toISOString());
    expect(lockChangePoint(running, null, NOW)).toEqual(NOW);
  });

  it("gaat open op de eerste grens: geen levensteken of het maximum", () => {
    expect(closesAt(session(), NOW).getTime()).toBe(NOW.getTime() + STUDY_AWAY_SECONDS * 1000);
    const long = session({ startedAt: new Date("2026-08-25T01:00:00.000Z") });
    expect(closesAt(long, NOW).getTime()).toBe(NOW.getTime() + 60 * 60 * 1000);
  });
});

/**
 * Pauzeren of stoppen zonder netwerk, later doorgestuurd. Het moment mag de sessie enkel
 * korter maken dan doortellen: nooit voor het laatste levensteken, nooit in de toekomst.
 */
describe("een actie die de app zonder netwerk deed", () => {
  const at = async (iso: string | null) => (await actionMoment("u1", iso, NOW)).toISOString();

  it("valt tussen het laatste levensteken en nu", async () => {
    findFirst.mockResolvedValue(session({ lastSeenAt: new Date("2026-08-25T11:00:00.000Z") }));
    expect(await at("2026-08-25T11:20:00.000Z")).toBe("2026-08-25T11:20:00.000Z");
    expect(await at("2026-08-25T10:30:00.000Z")).toBe("2026-08-25T11:00:00.000Z");
    expect(await at("2026-08-25T13:00:00.000Z")).toBe(NOW.toISOString());
  });

  it("is nu zonder moment, met een onzinnig moment of zonder open sessie", async () => {
    findFirst.mockResolvedValue(session({ lastSeenAt: new Date("2026-08-25T11:00:00.000Z") }));
    expect(await at(null)).toBe(NOW.toISOString());
    expect(await at("gisteren")).toBe(NOW.toISOString());
    findFirst.mockResolvedValue(null);
    expect(await at("2026-08-25T11:20:00.000Z")).toBe(NOW.toISOString());
  });

  it("laat een sessie aan een ander gebouw staan", async () => {
    findFirst.mockResolvedValue(session({ buildId: "b2" }));
    expect(await actionApplies("u1", "b1")).toBe(false);
    expect(await actionApplies("u1", "b2")).toBe(true);
    expect(await actionApplies("u1", null)).toBe(true);
  });
});

describe("een lopende sessie", () => {
  it("telt tot nu zolang de app zich meldt", () => {
    expect(netSeconds(session(), NOW)).toBe(2 * 60 * 60);
    expect(isLive(session(), NOW)).toBe(true);
  });

  it("telt door wanneer de app dicht is: de telefoon ligt weg", () => {
    // Om 11:00 meldde de app zich laatst; om 12:00 studeert die nog altijd.
    const away = session({ lastSeenAt: new Date("2026-08-25T11:00:00.000Z") });
    expect(isLive(away, NOW)).toBe(true);
    expect(netSeconds(away, NOW)).toBe(2 * 60 * 60);
  });

  it("houdt op na de grens zonder levensteken", () => {
    // De app zweeg om 06:00 en niemand stopte; om 12:00 telt dat tot 09:00 en
    // niet tot nu, anders levert een vergeten teller een nachtshift op.
    const forgotten = session({
      startedAt: new Date("2026-08-25T05:00:00.000Z"),
      lastSeenAt: new Date("2026-08-25T06:00:00.000Z"),
    });
    expect(isLive(forgotten, NOW)).toBe(false);
    expect(netSeconds(forgotten, NOW)).toBe(60 * 60 + STUDY_AWAY_SECONDS);
  });

  it("laat een lopend gebouw langer dan drie uur afwerken zonder de app te openen", () => {
    // Sint-Michielskerk (3u30): telefoon meteen weggelegd, na 3u37 teruggekeken.
    const start = new Date("2026-08-25T08:30:00.000Z");
    const michiel = session({
      startedAt: start,
      lastSeenAt: new Date("2026-08-25T08:30:10.000Z"),
      build: { building: "michiel", mode: "timer" },
    });
    const back = new Date("2026-08-25T12:07:00.000Z");
    expect(isLive(michiel, back)).toBe(true);
    expect(netSeconds(michiel, back)).toBe(217 * 60);
    expect(closesAt(michiel, start).getTime()).toBe(start.getTime() + (210 * 60 + STUDY_FINISH_GRACE_SECONDS) * 1000);

    // Wie de telefoon de hele nacht vergeet, krijgt niet meer dan het gebouw + de marge.
    const nextMorning = new Date("2026-08-26T08:00:00.000Z");
    expect(isLive(michiel, nextMorning)).toBe(false);
    expect(netSeconds(michiel, nextMorning)).toBe(210 * 60 + STUDY_FINISH_GRACE_SECONDS);
  });

  it("rekent bij een pomodoro ook de pauzerondes mee voor het einde van het gebouw", () => {
    // Universiteitshal (6u focus) met pomodoro 50/10: 7 pauzes van 10 min = 7u10 kloktijd.
    const start = new Date("2026-08-25T08:00:00.000Z");
    const hal = session({
      startedAt: start,
      lastSeenAt: start,
      focusSeconds: 50 * 60,
      breakSeconds: 10 * 60,
      build: { building: "hal", mode: "pomodoro" },
    });
    const done = new Date("2026-08-25T15:15:00.000Z");
    expect(isLive(hal, done)).toBe(true);
    expect(netSeconds(hal, done)).toBe(365 * 60);
    expect(closesAt(hal, start).getTime()).toBe(start.getTime() + (430 * 60 + STUDY_FINISH_GRACE_SECONDS) * 1000);
  });

  it("breekt een lange pauze ook bij een groot gebouw na drie uur af", () => {
    // Gepauzeerd na een half uur en pas de volgende dag terug: het gebouw stort in.
    const paused = session({
      startedAt: new Date("2026-08-25T19:00:00.000Z"),
      pausedAt: new Date("2026-08-25T19:30:00.000Z"),
      lastSeenAt: new Date("2026-08-25T21:00:00.000Z"),
      build: { building: "michiel", mode: "timer" },
    });
    // Zelfs met een levensteken om 21:00 loopt de pauze sinds 19:30, dus om 22:31 is het gedaan.
    expect(isLive(paused, new Date("2026-08-25T22:29:00.000Z"))).toBe(true);
    expect(isLive(paused, new Date("2026-08-25T22:31:00.000Z"))).toBe(false);
    expect(closesAt(paused, new Date("2026-08-25T21:00:00.000Z")).toISOString()).toBe("2026-08-25T22:30:00.000Z");
  });

  it("houdt een stopwatch en een kort gebouw gewoon op drie uur zonder levensteken", () => {
    const start = new Date("2026-08-25T08:00:00.000Z");
    const stopwatch = session({ startedAt: start, lastSeenAt: start, build: { building: "michiel", mode: "stopwatch" } });
    const kot = session({ startedAt: start, lastSeenAt: start, build: { building: "kot", mode: "timer" } });
    const later = new Date("2026-08-25T11:05:00.000Z");
    expect(isLive(stopwatch, later)).toBe(false);
    expect(isLive(kot, later)).toBe(false);
  });

  it("vraagt na de grens of je je teller vergat, en telt tot dan enkel tot de grens", () => {
    // Intake #44: vier uur aan een stuk met een stopwatch, telefoon weg om 08:00.
    const start = new Date("2026-08-25T08:00:00.000Z");
    const morning = session({ startedAt: start, lastSeenAt: start, build: { building: "michiel", mode: "stopwatch" } });
    const back = new Date("2026-08-25T12:00:00.000Z");
    expect(awaitsAnswer(morning, back)).toBe(true);
    expect(netSeconds(morning, back)).toBe(STUDY_AWAY_SECONDS);
    // "Nee, ik studeerde door": met een levensteken van nu telt alles.
    expect(netSeconds({ ...morning, lastSeenAt: back }, back)).toBe(4 * 60 * 60);
  });

  it("vraagt niets zolang de app zich meldt, bij een pauze, of als alles meer dan het maximum zou zijn", () => {
    expect(awaitsAnswer(session(), NOW)).toBe(false);
    const paused = session({
      startedAt: new Date("2026-08-25T05:00:00.000Z"),
      lastSeenAt: new Date("2026-08-25T06:00:00.000Z"),
      pausedAt: new Date("2026-08-25T06:00:00.000Z"),
    });
    expect(awaitsAnswer(paused, NOW)).toBe(false);
    // Een vergeten teller van gisteravond: geen vraag, die sluit op de grens zoals vroeger.
    const night = session({
      startedAt: new Date("2026-08-24T22:00:00.000Z"),
      lastSeenAt: new Date("2026-08-24T22:00:00.000Z"),
    });
    expect(awaitsAnswer(night, NOW)).toBe(false);
    expect(awaitsAnswer(session({ endedAt: NOW, seconds: 60 }), NOW)).toBe(false);
  });

  it("trekt een pauze af, maar pas na de marge van een minuut", () => {
    const short = session({ pausedAt: new Date("2026-08-25T11:59:30.000Z") });
    expect(netSeconds(short, NOW)).toBe(2 * 60 * 60);

    const long = session({ pausedAt: new Date("2026-08-25T11:30:00.000Z") });
    // Dertig minuten weg, waarvan de eerste minuut niet telt.
    expect(netSeconds(long, NOW)).toBe(2 * 60 * 60 - (30 * 60 - 60));
  });

  it("loopt na acht uur gewoon door zolang de app zich meldt", () => {
    // Een lid liet de hele dag dezelfde stopwatch lopen, en die stopte zonder uitleg op acht uur.
    const day = session({ startedAt: new Date("2026-08-25T02:00:00.000Z") });
    expect(netSeconds(day, NOW)).toBe(10 * 60 * 60);
    expect(isLive(day, NOW)).toBe(true);
  });

  it("vraagt ook na een lange dag of je je teller vergat, maar niet na een hele nacht", () => {
    // Zes uur gestudeerd, dan vier uur zonder de app: samen tien uur.
    const day = session({
      startedAt: new Date("2026-08-25T02:00:00.000Z"),
      lastSeenAt: new Date("2026-08-25T08:00:00.000Z"),
    });
    expect(awaitsAnswer(day, NOW)).toBe(true);
    // Negen uur zonder de app, ook al blijft het onder het maximum: die sluit op de grens.
    const night = session({
      startedAt: new Date("2026-08-25T03:00:00.000Z"),
      lastSeenAt: new Date("2026-08-25T03:00:00.000Z"),
    });
    expect(netSeconds({ ...night, lastSeenAt: NOW }, NOW)).toBeLessThan(STUDY_MAX_SECONDS);
    expect(awaitsAnswer(night, NOW)).toBe(false);
    expect(netSeconds(night, NOW)).toBe(STUDY_AWAY_SECONDS);
  });

  it("kapt af op de maximumduur", () => {
    const marathon = session({ startedAt: new Date("2026-08-24T20:00:00.000Z") });
    expect(netSeconds(marathon, NOW)).toBe(STUDY_MAX_SECONDS);
  });

  it("gebruikt het vastgelegde getal zodra de sessie afgesloten is", () => {
    const done = session({ endedAt: new Date("2026-08-25T11:00:00.000Z"), seconds: 1234 });
    expect(netSeconds(done, NOW)).toBe(1234);
    expect(isLive(done, NOW)).toBe(false);
  });
});

describe("dagen en weken", () => {
  it("splitst een sessie op middernacht", () => {
    // 23:30 tot 2:30 Brusselse tijd (zomeruur), drie uur zonder pauze: een half uur op de
    // dag waarop ze begon, de rest op de dag erna (15 december 2026).
    const late = session({
      startedAt: new Date("2026-08-24T21:30:00.000Z"),
      endedAt: new Date("2026-08-25T00:30:00.000Z"),
      seconds: 3 * 60 * 60,
    });
    const totals = totalsPerDay([late], NOW);
    expect(totals.get("2026-08-24")).toBe(30 * 60);
    expect(totals.get("2026-08-25")).toBe(150 * 60);
  });

  it("legt een pauze na middernacht niet op de nieuwe dag", () => {
    // 23:00 tot 2:00, met een pauze van 0:00 tot 1:30: anderhalf uur gestudeerd, waarvan
    // een uur voor middernacht.
    const start = new Date("2026-08-24T21:00:00.000Z").getTime();
    const paused = session({
      startedAt: new Date(start),
      endedAt: new Date(start + 3 * 60 * 60 * 1000),
      seconds: 90 * 60,
      pausedSeconds: 90 * 60,
      pauses: [[start + 60 * 60 * 1000, start + 150 * 60 * 1000]],
    });
    const totals = totalsPerDay([paused], NOW);
    expect(totals.get("2026-08-24")).toBe(60 * 60);
    expect(totals.get("2026-08-25")).toBe(30 * 60);
  });

  it("telt een lopende sessie van gisteren vanaf middernacht mee voor vandaag", () => {
    const running = session({
      startedAt: new Date("2026-08-24T21:50:00.000Z"),
      lastSeenAt: new Date("2026-08-24T22:30:00.000Z"),
    });
    const at = new Date("2026-08-24T22:30:00.000Z");
    const midnight = new Date("2026-08-24T22:00:00.000Z");
    expect(secondsWithin(running, midnight, new Date(8.64e15), at)).toBe(30 * 60);
    const piece = clipSession(running, midnight, new Date("2026-08-25T22:00:00.000Z"), at);
    expect(piece?.startedAt).toEqual(midnight);
    expect(piece?.endedAt).toBeNull();
    expect(piece && netSeconds(piece, at)).toBe(30 * 60);
    expect(piece && isLive(piece, at)).toBe(true);
  });

  it("knipt het einde van een sessie af op de grens", () => {
    const late = session({
      startedAt: new Date("2026-08-24T21:30:00.000Z"),
      endedAt: new Date("2026-08-25T00:30:00.000Z"),
      seconds: 3 * 60 * 60,
    });
    const piece = clipSession(late, new Date("2026-08-23T22:00:00.000Z"), new Date("2026-08-24T22:00:00.000Z"), NOW);
    expect(piece?.endedAt).toEqual(new Date("2026-08-24T22:00:00.000Z"));
    expect(piece?.seconds).toBe(30 * 60);
    expect(clipSession(late, new Date("2026-08-25T22:00:00.000Z"), new Date("2026-08-26T22:00:00.000Z"), NOW)).toBeNull();
  });

  it("laat de week op maandag beginnen", () => {
    // 25 augustus 2026 is een dinsdag; de week begint dan op maandag de 24e om
    // middernacht Brusselse tijd, en dat is 22:00 UTC op de 23e (zomeruur).
    expect(weekStart(NOW).toISOString()).toBe("2026-08-23T22:00:00.000Z");
  });

  it("laat een zondag bij de week ervoor horen", () => {
    const sunday = new Date("2026-08-30T12:00:00.000Z");
    expect(weekStart(sunday).toISOString()).toBe("2026-08-23T22:00:00.000Z");
  });
});

describe("de reeks", () => {
  const goal = 4 * 60 * 60;

  it("telt de dagen op rij waarop het doel gehaald werd", () => {
    const totals = new Map([
      ["2026-08-25", goal],
      ["2026-08-24", goal + 100],
      ["2026-08-23", goal],
      ["2026-08-22", goal - 1],
    ]);
    expect(streakFrom(totals, goal, NOW)).toBe(3);
  });

  it("breekt niet omdat vandaag nog maar net begonnen is", () => {
    // Om negen uur 's ochtends heb je je dag nog niet gehaald. De reeks van
    // gisteren hoort dan gewoon te blijven staan; anders springt ze elke ochtend
    // op nul en 's avonds terug op tien.
    const totals = new Map([
      ["2026-08-25", 10 * 60],
      ["2026-08-24", goal],
      ["2026-08-23", goal],
    ]);
    expect(streakFrom(totals, goal, NOW)).toBe(2);
  });

  it("is nul wanneer gisteren ook al niet gehaald werd", () => {
    expect(streakFrom(new Map([["2026-08-20", goal]]), goal, NOW)).toBe(0);
  });
});

describe("een groepscode", () => {
  it("haalt opmaak weg en maakt er hoofdletters van", () => {
    expect(normaliseCode(" ab3-k7m ")).toBe("AB3K7M");
    expect(normaliseCode("ab3k7m")).toBe("AB3K7M");
  });

  it("gokt niet welk teken je bedoelde", () => {
    // O en 0 zitten allebei niet in het alfabet. Er wordt dus niets vervangen: zo'n
    // code hoort "niet gevonden" te geven en je niet stilletjes ergens binnen te
    // laten waar je niet hoort.
    expect(normaliseCode("O0I1AB")).toBe("O0I1AB");
  });

  it("houdt het op zes tekens", () => {
    expect(normaliseCode("ABCDEFGHIJ")).toBe("ABCDEF");
  });
});

describe("de periode van de praesidiumcompetitie", () => {
  it("is in december de blok, vanaf half december", () => {
    expect(studyPeriod(new Date("2026-12-20T12:00:00.000Z")).period).toEqual({ kind: "blok", from: "2026-12-14" });
  });

  it("is in november het semester", () => {
    expect(studyPeriod(new Date("2026-11-30T12:00:00.000Z")).period).toEqual({ kind: "semester", from: "2026-09-14" });
  });

  it("loopt in januari door vanaf de blok van december", () => {
    expect(studyPeriod(new Date("2027-01-10T12:00:00.000Z")).period).toEqual({ kind: "blok", from: "2026-12-14" });
  });

  it("begint om middernacht in Brussel", () => {
    expect(studyPeriod(new Date("2026-12-20T12:00:00.000Z")).from.toISOString()).toBe("2026-12-13T23:00:00.000Z");
  });
});
