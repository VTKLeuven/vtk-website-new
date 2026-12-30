import { describe, expect, it, vi } from "vitest";

/**
 * Samen blokken als pixelstad: wat een gebouw oplevert, hoe een pomodoro telt en
 * wat een figuur mag zijn. De databankkant (sluiten, kopen, berichten) staat in
 * `test/integration/study-city.integration.ts`.
 */

vi.mock("@vtk/db", () => ({ prisma: {} }));

import {
  STUDY_AVATARS,
  STUDY_AVATAR_VARIANT_PRICE,
  STUDY_AVATAR_VARIANTS,
  STUDY_EARNED_AVATARS,
  STUDY_BUILDINGS,
  STUDY_BUILDINGS_BEFORE_2026_12_18,
  STUDY_DRAWING_EMPTY,
  STUDY_DRAWING_PALETTE,
  STUDY_DRAWING_PRICE,
  STUDY_LANDMARKS,
  STUDY_LOOK_DEFAULT,
  STUDY_LOOK_ITEMS,
  STUDY_LOOK_SAME,
  STUDY_LOOK_VARIANTS,
  STUDY_LOOK_MAX_EXTRAS,
  STUDY_LOOK_PARTS,
  currentLandmarkKey,
  isStudyDrawing,
  parseStudyLookKey,
  builtMinutes,
  stopwatchBuilding,
  studyAvatarBase,
  studyAvatarVariants,
  studyBuildingMinutes,
  studyLandmarkSeconds,
  studyLookKey,
  studyLookBase,
  studyLookPaidKeys,
  studyLookPrice,
  studyLookVariants,
} from "@/lib/app-api/contract";
import { appStudyLookSchema, appStudyShopSchema } from "@/lib/app-api/schemas";
import { STUDY_MAX_SECONDS, activeSpans, breaksOf, clipSession, netSeconds, pomodoroPosition, streakFrom, type StudySessionRow } from "@/lib/app-api/study";
import {
  StudyShopError,
  achievementProgress,
  buyStudyItem,
  cityRange,
  earnedAvatarKeys,
  freeDayAllowed,
  longestStreak,
  readStudyDrawings,
  readStudyLook,
  saveStudyLook,
  secondsPerSubject,
  studyItemPrice,
} from "@/lib/app-api/studyCity";
import { STUDY_KRING_SASH_KEYS, onePerLine } from "@/lib/app-api/studyEasterEggs";
import { parseBuildingLocks } from "@/lib/app-api/studyLockRules";
import { buildReward, earnableSeconds, nightSeconds } from "@/lib/app-api/studyRewards";
import { lengthsOf, rhythmOf, secondsPerHour, sittingBreaks } from "@/lib/app-api/studyStats";
import { longestFocus, longestStretch, sittingPauses, sittingsOf } from "@/lib/app-api/studyStretch";
import { ymdKey } from "@/lib/brussels";

const START = new Date("2026-12-03T10:00:00.000Z");
const after = (minutes: number) => new Date(START.getTime() + minutes * 60_000);

function pomodoro(overrides: Partial<StudySessionRow> = {}, seen = 0): StudySessionRow {
  return {
    id: "s1",
    userId: "u1",
    subject: null,
    subjectHidden: false,
    startedAt: START,
    endedAt: null,
    pausedAt: null,
    pausedSeconds: 0,
    lastSeenAt: after(seen),
    seconds: null,
    locked: true,
    buildId: "b1",
    focusSeconds: 25 * 60,
    breakSeconds: 5 * 60,
    cycleOffset: 0,
    cycleSkip: 0,
    landmark: null,
    ...overrides,
  };
}

describe("een pomodoro", () => {
  it("staat stil in de pauze en loopt daarna vanzelf door", () => {
    expect(netSeconds(pomodoro(), after(20))).toBe(20 * 60);
    expect(netSeconds(pomodoro(), after(28))).toBe(25 * 60);
    expect(pomodoroPosition(pomodoro(), after(28))).toBe(28 * 60);
    expect(netSeconds(pomodoro(), after(40))).toBe(35 * 60);
    expect(pomodoroPosition(pomodoro(), after(40))).toBe(10 * 60);
  });

  it("telt door voorbij het werkblok wanneer je zelf pauze neemt (intake #43)", () => {
    const manual = pomodoro({ manualBreaks: true });
    // Geen pauze na 25 minuten: de tijd telt door, en de ronde duurt al 40 minuten.
    expect(netSeconds(manual, after(40))).toBe(40 * 60);
    expect(pomodoroPosition(manual, after(40))).toBe(40 * 60);
    // Na een pauze van tien minuten (op slot, dus zonder marge) begint de ronde opnieuw.
    const resumed = pomodoro({ manualBreaks: true, pausedSeconds: 10 * 60, cycleOffset: -40 * 60 });
    expect(netSeconds(resumed, after(50))).toBe(40 * 60);
    expect(pomodoroPosition(resumed, after(50))).toBe(0);
    expect(pomodoroPosition(resumed, after(62))).toBe(12 * 60);
    expect(netSeconds(resumed, after(62))).toBe(52 * 60);
  });

  it("geeft geen tijd voor een pauze die je oversloeg", () => {
    // Na 26 minuten overgeslagen: vier minuten pauze minder.
    const skipped = pomodoro({ cycleSkip: 4 * 60 });
    expect(netSeconds(skipped, after(26))).toBe(25 * 60);
    expect(netSeconds(skipped, after(36))).toBe(35 * 60);
  });

  it("telt verder waar de vorige rij stopte wanneer het slot wisselde", () => {
    // De nieuwe rij begint tien minuten ver in de ronde.
    const next = pomodoro({ cycleOffset: 10 * 60 });
    expect(netSeconds(next, after(15))).toBe(15 * 60);
    expect(netSeconds(next, after(19))).toBe(15 * 60);
    expect(netSeconds(next, after(25))).toBe(20 * 60);
  });

  it("laat de klok stilstaan wanneer je zelf pauzeert", () => {
    const paused = pomodoro({ pausedAt: after(10) }, 10);
    expect(netSeconds(paused, after(60))).toBe(10 * 60);
    expect(pomodoroPosition(paused, after(60))).toBe(10 * 60);
  });
});

describe("de pauzes die een pomodoro zelf nam (intake #68)", () => {
  const ms = (minutes: number) => after(minutes).getTime();
  const done = (overrides: Partial<StudySessionRow> = {}) =>
    pomodoro({ endedAt: after(80), seconds: 70 * 60, pauses: [], ...overrides });

  it("volgen uit de klok, en wat overblijft zijn de werkblokken", () => {
    expect(breaksOf(done(), after(90))).toEqual([
      [ms(25), ms(30)],
      [ms(55), ms(60)],
    ]);
    expect(activeSpans(done(), after(90))).toEqual([
      [ms(0), ms(25)],
      [ms(30), ms(55)],
      [ms(60), ms(80)],
    ]);
    // Samen precies de netto tijd.
    expect(netSeconds(done({ endedAt: null, seconds: null, lastSeenAt: after(80) }), after(80))).toBe(70 * 60);
  });

  it("schuiven op met een pauze die je zelf nam", () => {
    const own = done({ pausedSeconds: 10 * 60, pauses: [[ms(10), ms(20)]] });
    expect(breaksOf(own, after(90))).toEqual([
      [ms(35), ms(40)],
      [ms(65), ms(70)],
    ]);
  });

  it("lopen door over een knip aan het slot, en zijn dan één pauze", () => {
    const a = done({ id: "a", endedAt: after(27), seconds: 25 * 60, endedReason: "lock" });
    const b = done({ id: "b", startedAt: after(27), endedAt: after(50), seconds: 20 * 60, cycleOffset: 27 * 60 });
    expect(sittingBreaks([a, b], after(90))).toEqual([[ms(25), ms(30)]]);
  });

  it("weten we niet van een oude rij waarin je er een oversloeg, en zijn er niet bij een timer", () => {
    expect(breaksOf(done({ cycleSkip: 4 * 60 }), after(90))).toBeNull();
    expect(breaksOf(done({ manualBreaks: true }), after(90))).toEqual([]);
    expect(breaksOf(done({ focusSeconds: null, breakSeconds: null }), after(90))).toEqual([]);
  });

  it("tellen niet als je ze binnen de minuut oversloeg", () => {
    const fast = done({ endedAt: new Date(ms(25) + 30_000), seconds: 25 * 60, endedReason: "skip" });
    const next = done({ id: "b", startedAt: new Date(ms(25) + 30_000), endedAt: after(45), seconds: 19.5 * 60 });
    expect(breaksOf(fast, after(90))).toEqual([]);
    // Zonder pauze ertussen is het één stuk.
    expect(longestStretch([fast, next], after(90))).toBe(44.5 * 60);
    const slow = done({ endedAt: after(28), seconds: 25 * 60, endedReason: "skip" });
    expect(breaksOf(slow, after(90))).toEqual([[ms(25), ms(28)]]);
  });

  it("blijven juist als enkel het einde van de rij in de periode valt", () => {
    const clipped = clipSession(done(), after(40), after(200), after(200));
    expect(clipped?.cycleOffset).toBe(10 * 60);
    expect(breaksOf(clipped!, after(200))).toEqual([[ms(55), ms(60)]]);
    expect(clipped?.seconds).toBe(35 * 60);
  });
});

describe("muntjes", () => {
  const closed = (from: string, to: string, locked = true) => {
    const startedAt = new Date(from);
    const endedAt = new Date(to);
    return { startedAt, endedAt, seconds: (endedAt.getTime() - startedAt.getTime()) / 1000, locked };
  };
  const reward = (overrides: Partial<Parameters<typeof buildReward>[0]> = {}) =>
    buildReward({ earnable: 7200, locked: 7200, earlier: 0, minutes: 120, finished: true, streak: 0, ...overrides });

  it("geeft er één per vijf minuten, en een extraatje wie zijn timer uitzit", () => {
    expect(reward()).toEqual({ time: 24, finished: 4, streak: 0, total: 28, capped: false });
    expect(reward({ finished: false }).total).toBe(24);
  });

  it("maakt veel kleine gebouwen niet lonender dan één groot", () => {
    const park = reward({ earnable: 600, locked: 600, minutes: 10 });
    expect(park.total * 12).toBeLessThanOrEqual(reward().total);
  });

  it("geeft niets voor tijd zonder slot, ook geen extraatje", () => {
    expect(earnableSeconds(closed("2026-12-03T10:00:00Z", "2026-12-03T12:00:00Z", false))).toBe(0);
    expect(reward({ earnable: 0, locked: 0, streak: 9 }).total).toBe(0);
  });

  it("stopt na acht uur op een dag", () => {
    expect(reward({ earlier: 7.5 * 3600 })).toMatchObject({ time: 6, capped: true });
    expect(reward({ earlier: 9 * 3600 })).toMatchObject({ total: 0, capped: true });
  });

  it("geeft niets tussen een en zes uur 's nachts in Brussel", () => {
    // In de winter is Brussel een uur voor op UTC.
    expect(nightSeconds(new Date("2026-12-03T23:00:00Z"), new Date("2026-12-04T02:00:00Z"))).toBe(2 * 3600);
    expect(earnableSeconds(closed("2026-12-03T23:00:00Z", "2026-12-04T02:00:00Z"))).toBe(3600);
    expect(earnableSeconds(closed("2026-12-04T02:00:00Z", "2026-12-04T04:00:00Z"))).toBe(0);
    // En in de zomer twee uur.
    expect(nightSeconds(new Date("2026-06-03T22:00:00Z"), new Date("2026-06-04T01:00:00Z"))).toBe(2 * 3600);
  });

  it("beloont een reeks vanaf twee dagen, met hoogstens vijf", () => {
    expect(reward({ streak: 1 }).streak).toBe(0);
    expect(reward({ streak: 2 }).streak).toBe(2);
    expect(reward({ streak: 30 }).streak).toBe(5);
  });
});

describe("gebouwen", () => {
  it("staan van klein naar groot, want de stopwatch leest ze zo", () => {
    const minutes = STUDY_BUILDINGS.map((entry) => entry.minutes);
    expect([...minutes].sort((a, b) => a - b)).toEqual(minutes);
    expect(new Set(STUDY_BUILDINGS.map((entry) => entry.key)).size).toBe(STUDY_BUILDINGS.length);
  });

  it("geeft bij een stopwatch het grootste waar je tijd voor volstaat", () => {
    expect(stopwatchBuilding(0, "a")).toBe("bos");
    expect(stopwatchBuilding(59 * 60, "a")).toBe("alma3");
    expect(stopwatchBuilding(10 * 3600, "a")).toBe("hal");
    expect(stopwatchBuilding(8 * 3600 - 1, "a")).toBe("abinbev");
    const eighty = new Set(["a", "b", "c"].map((seed) => stopwatchBuilding(80 * 60, seed)));
    expect(eighty).toEqual(new Set(["begijnhof", "totem"]));
  });

  it("laat de Universiteitshal het langst duren, en past ze in de langste sessie", () => {
    expect(STUDY_BUILDINGS.at(-1)).toEqual({ key: "hal", minutes: 480 });
    expect((STUDY_BUILDINGS.at(-1)?.minutes ?? 0) * 60).toBeLessThanOrEqual(STUDY_MAX_SECONDS);
  });

  it("laat een gebouw van voor 18 december 2026 zijn oude duur houden", () => {
    expect(builtMinutes({ building: "kot" })).toBe(25);
    expect(builtMinutes({ building: "kot", minutes: null })).toBe(25);
    expect(builtMinutes({ building: "kot", minutes: 35 })).toBe(35);
    expect(builtMinutes({ building: "waaiberg" })).toBe(45);
    expect(builtMinutes({ building: "imec" })).toBe(150);
    expect(builtMinutes({ building: "bestaatniet" })).toBeNull();
    for (const [key, old] of Object.entries(STUDY_BUILDINGS_BEFORE_2026_12_18)) {
      expect(old).toBeLessThan(studyBuildingMinutes(key) ?? 0);
    }
  });
});

describe("grote bouwwerken", () => {
  it("kies je niet met een timer, maar een oudere app mag ze nog bouwen", () => {
    for (const { key } of STUDY_LANDMARKS) {
      expect(STUDY_BUILDINGS.some((entry) => (entry.key as string) === key)).toBe(false);
    }
    // Gasthuisberg was nooit een gebouw voor een timer.
    for (const key of ["bib", "imec", "kasteel", "stadhuis", "oudemarkt"]) expect(studyBuildingMinutes(key)).toBeGreaterThan(0);
    expect(studyBuildingMinutes("gasthuis")).toBeNull();
    expect(studyLandmarkSeconds("stadhuis")).toBe(250 * 3600);
    expect(studyLandmarkSeconds("oudemarkt")).toBe(150 * 3600);
    expect(studyLandmarkSeconds("gasthuis")).toBe(100 * 3600);
    expect(studyBuildingMinutes("wtk")).toBe(220);
    expect(studyLandmarkSeconds("cba")).toBeNull();
  });

  it("geeft de sleutel van een groot bouwwerk zoals hij nu heet", () => {
    expect(currentLandmarkKey("gasthuis")).toBe("gasthuis");
    expect(currentLandmarkKey("kasteel")).toBe("kasteel");
    expect(currentLandmarkKey("cba")).toBeNull();
    expect(currentLandmarkKey(null)).toBeNull();
  });
});

describe("de reeks en de vrije dagen", () => {
  const goal = 3600;
  const now = new Date("2026-12-04T18:00:00Z");
  const totals = new Map([
    ["2026-12-01", 4000],
    ["2026-12-02", 4000],
    ["2026-12-04", 4000],
  ]);

  it("loopt door over een vrije dag, zonder die mee te tellen", () => {
    expect(streakFrom(totals, goal, now)).toBe(1);
    expect(streakFrom(totals, goal, now, new Set(["2026-12-03"]))).toBe(3);
    expect(longestStreak(totals, goal, new Set(["2026-12-03"]))).toBe(3);
    expect(longestStreak(totals, goal, new Set())).toBe(2);
  });

  it("laat je er een nemen van gisteren tot veertien dagen vooruit", () => {
    expect(freeDayAllowed("2026-12-02", now)).toBe(false);
    expect(freeDayAllowed("2026-12-03", now)).toBe(true);
    expect(freeDayAllowed("2026-12-18", now)).toBe(true);
    expect(freeDayAllowed("2026-12-19", now)).toBe(false);
  });
});

describe("het eiland per periode", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const range = (period: "dag" | "week" | "maand" | "jaar", back = 0) => {
    const { from, to } = cityRange(period, back, now);
    return [ymdKey(from), ymdKey(to)];
  };

  it("kent de grenzen", () => {
    expect(range("dag", 1)).toEqual(["2026-12-02", "2026-12-02"]);
    expect(range("week")).toEqual(["2026-11-30", "2026-12-06"]);
    expect(range("maand")).toEqual(["2026-12-01", "2026-12-31"]);
    expect(range("maand", 10)).toEqual(["2026-02-01", "2026-02-28"]);
    expect(range("jaar")).toEqual(["2026-09-01", "2027-08-31"]);
    expect(range("jaar", 1)).toEqual(["2025-09-01", "2026-08-31"]);
  });

  it("telt een vak samen, los van hoofdletters", () => {
    const row = (subject: string | null, seconds: number) => pomodoro({ subject, seconds, endedAt: after(60) });
    expect(secondsPerSubject([row("Analyse", 100), row("analyse ", 200), row(null, 50)], now)).toEqual([
      { name: "analyse", seconds: 300 },
      { name: null, seconds: 50 },
    ]);
  });
});

describe("prestaties", () => {
  it("rekent enkel af wat af is, en vroeg is niet midden in de nacht", () => {
    const build = (building: string, at: string, seconds: number, completed = true) => ({
      building,
      startedAt: new Date(at),
      seconds,
      completed,
    });
    const progress = achievementProgress({
      builds: [
        build("cba", "2026-12-01T06:30:00Z", 2700),
        build("cba", "2026-12-01T10:00:00Z", 1200, false),
        build("bos", "2026-12-02T02:00:00Z", 1600),
        build("bos", "2026-12-02T06:30:00Z", 600),
      ],
      totals: new Map([
        ["2026-12-01", 50_000],
        ["2026-12-06", 40_000],
        ["2026-12-07", 1],
      ]),
      goalSeconds: 3600,
      freeDays: new Set(),
    });
    expect(progress.first[0]).toEqual({ progress: 3, target: 1 });
    expect(progress.cba10[0].progress).toBe(1);
    expect(progress.early5[0].progress).toBe(1);
    expect(progress.week25[0]).toEqual({ progress: 90_000, target: 90_000 });
    expect(progress.all[0].progress).toBe(2);
  });

  it("geeft elke prestatie drie niveaus, en brons is wat ze altijd was", () => {
    const done = (building: string) => ({ building, startedAt: new Date("2026-12-01T10:00:00Z"), seconds: 3600, completed: true });
    const progress = achievementProgress({
      builds: [...Array(3)].flatMap(() => [done("bos"), done("cba")]),
      totals: new Map([["2026-12-01", 30 * 3600]]),
      goalSeconds: 3600,
      freeDays: new Set(),
      visits: 7,
    });
    expect(progress.first.map((tier) => tier.target)).toEqual([1, 25, 100]);
    expect(progress.all.map((tier) => tier.progress)).toEqual([2, 2, 0]);
    expect(progress.hours[0]).toEqual({ progress: 30 * 3600, target: 25 * 3600 });
    expect(progress.visits.map((tier) => tier.progress >= tier.target)).toEqual([true, false, false]);
  });
});

describe("verdiende avatars", () => {
  const sit = (iso: string, seconds = 1800) => ({ startedAt: new Date(iso), seconds });
  const landmark = (key: "bib" | "imec", completed: boolean) => ({ key, seconds: 0, completed });

  it("geeft een avatar per groot bouwwerk dat af is", () => {
    expect(earnedAvatarKeys({ landmarks: [landmark("bib", true), landmark("imec", false)], builds: [] })).toEqual(["bibliothecaris"]);
  });

  it("geeft de vleermuis na vijf keer na middernacht, elk minstens een kwartier", () => {
    // December: Brussel is UTC+1, dus 00:30 UTC is 01:30 in Brussel.
    const nights = [1, 2, 3, 4].map((day) => sit(`2026-12-0${day}T00:30:00Z`));
    expect(earnedAvatarKeys({ landmarks: [], builds: nights })).toEqual([]);
    expect(earnedAvatarKeys({ landmarks: [], builds: [...nights, sit("2026-12-05T00:30:00Z", 600)] })).toEqual([]);
    expect(earnedAvatarKeys({ landmarks: [], builds: [...nights, sit("2026-12-05T00:30:00Z")] })).toEqual(["vleermuis"]);
  });

  it("geeft de egel op een zondag voor half negen, niet in de nacht ervoor", () => {
    // 6 december 2026 is een zondag.
    expect(earnedAvatarKeys({ landmarks: [], builds: [sit("2026-12-06T07:00:00Z")] })).toEqual(["egel"]);
    expect(earnedAvatarKeys({ landmarks: [], builds: [sit("2026-12-06T07:45:00Z")] })).toEqual([]);
    expect(earnedAvatarKeys({ landmarks: [], builds: [sit("2026-12-06T01:00:00Z")] })).toEqual([]);
  });
});

describe("vergrendelde gebouwen", () => {
  it("houdt enkel bestaande gebouwen met een prijs over", () => {
    expect(parseBuildingLocks({ kbc: 300, bos: 0, onbestaand: 50, cba: "120", kot: -4 })).toEqual({ cba: 120, kbc: 300 });
    expect(parseBuildingLocks(null)).toEqual({});
  });

  it("laat een stopwatch een gebouw dat dicht is overslaan", () => {
    expect(stopwatchBuilding(360 * 60, "x")).toBe("kbc");
    expect(stopwatchBuilding(360 * 60, "x", ["kbc"])).not.toBe("kbc");
  });
});

describe("statistieken", () => {
  const row = (id: string, buildId: string | null, from: number, to: number, seconds: number): StudySessionRow => ({
    ...pomodoro({ id, buildId, startedAt: after(from), endedAt: after(to), seconds }),
    focusSeconds: null,
    breakSeconds: null,
  });

  it("telt rijen van hetzelfde gebouw als één keer zitten", () => {
    const sittings = sittingsOf([row("a", "b1", 0, 30, 1800), row("b", "b1", 30, 60, 1800), row("c", null, 90, 100, 600)]);
    expect(sittings.map((rows) => rows.map((entry) => entry.id))).toEqual([["a", "b"], ["c"]]);
  });

  it("geeft begin en einde in minuten na middernacht, ook na middernacht verder", () => {
    // START is 11:00 in Brussel; de tweede keer loopt tot 00:30 de dag erna.
    const rhythm = rhythmOf([[row("a", null, 0, 60, 3600)], [row("b", null, 600, 810, 7200)]], after(900));
    expect(rhythm).toEqual({ averageStart: 660, averageEnd: 1470, earliestStart: 660, latestEnd: 1470 });
  });

  it("deelt elke keer in bij hoelang ze duurde", () => {
    expect(lengthsOf([0, 600, 1800, 3000, 5400, 9000])).toEqual([1, 2, 0, 1, 1]);
  });

  const ms = (minutes: number) => after(minutes).getTime();

  it("rekent het langste stuk zonder pauze, ook over een wissel van het slot heen", () => {
    // 0 tot 360 min, met pauzes van 60 tot 120 en van 200 tot 260; de wissel op 150.
    const a = { ...row("a", "b1", 0, 150, 90 * 60), pausedSeconds: 3600, pauses: [[ms(60), ms(120)]] };
    const b = { ...row("b", "b1", 150, 360, 150 * 60), pausedSeconds: 3600, pauses: [[ms(200), ms(260)]] };
    expect(sittingPauses([a, b], after(400))).toEqual([
      [ms(60), ms(120)],
      [ms(200), ms(260)],
    ]);
    expect(longestStretch([a, b], after(400))).toBe(100 * 60);
    // Zonder pauzes is het de hele keer.
    expect(longestStretch([row("c", null, 0, 90, 90 * 60)], after(400))).toBe(90 * 60);
  });

  it("laat het langste stuk doorlopen als je binnen vier minuten een nieuw gebouw begint", () => {
    // Gebouw af om 60, stop, een nieuw om 63 tot 120: samen 117 minuten zonder pauze.
    const first = [row("a", "b1", 0, 60, 60 * 60)];
    const next = [row("b", "b2", 63, 120, 57 * 60)];
    expect(longestFocus([first, next], after(200))).toBe(117 * 60);
    // Pas na vijf minuten: twee aparte stukken.
    expect(longestFocus([first, [row("c", "b3", 65, 120, 55 * 60)]], after(200))).toBe(60 * 60);
    // Een pauze in de tweede keer knipt het stuk daar.
    const paused = [{ ...row("d", "b4", 62, 150, 58 * 60), pausedSeconds: 30 * 60, pauses: [[ms(90), ms(120)]] }];
    expect(longestFocus([first, paused], after(200))).toBe(88 * 60);
    // Een pomodoro met zijn pauzes sluit niet aan.
    const tomato = [{ ...row("e", "b5", 62, 87, 25 * 60), focusSeconds: 25 * 60, breakSeconds: 5 * 60 }];
    expect(longestFocus([first, tomato], after(200))).toBe(60 * 60);
  });

  it("telt een oude keer met pauzes helemaal, want waar die vielen, weten we niet", () => {
    const old = { ...row("a", null, 0, 360, 240 * 60), pausedSeconds: 120 * 60, pauses: null };
    expect(sittingPauses([old], after(400))).toBeNull();
    expect(longestStretch([old], after(400))).toBe(240 * 60);
  });

  it("zet de tijd per uur niet in een pauze", () => {
    // START is 11:00 in Brussel: studeren van 11 tot 12 en van 13 tot 14, pauze ertussen.
    const session = { ...row("a", null, 0, 180, 120 * 60), pausedSeconds: 3600, pauses: [[ms(60), ms(120)]] };
    const hours = secondsPerHour([session], after(200));
    expect([hours[11], hours[12], hours[13]]).toEqual([3600, 0, 3600]);
  });

  it("laat het ritme stoppen waar je pauzeerde, niet waar je op stop drukte", () => {
    const session = { ...row("a", null, 0, 120, 60 * 60), pausedSeconds: 3600, pauses: [[ms(60), ms(120)]] };
    expect(rhythmOf([[session]], after(200))?.latestEnd).toBe(720);
  });
});

describe("je figuur", () => {
  const look = (changes: Record<string, unknown> = {}) => ({ ...STUDY_LOOK_DEFAULT, ...changes });
  const without = (source: object, ...fields: string[]) =>
    Object.fromEntries(Object.entries(source).filter(([key]) => !fields.includes(key)));
  const valid = (input: unknown) => appStudyLookSchema.safeParse(input).success;

  it("kent elk stuk bij zijn deel en naam, met een prijs", () => {
    expect(studyLookKey("top", "labojas")).toBe("top.labojas");
    expect(parseStudyLookKey("top.labojas")).toEqual({ part: "top", name: "labojas" });
    for (const key of [
      "top.bestaat",
      "trui.labojas",
      "labojas",
      "top.",
      ".labojas",
      "look:top.labojas",
      "top.constructor",
    ]) {
      expect(parseStudyLookKey(key)).toBeNull();
    }
    expect(studyLookPrice("top.tshirt_wit")).toBe(0);
    expect(studyLookPrice("top.labojas")).toBe(120);
    expect(studyLookPrice("extras.lint")).toBe("praesidium");
    expect(studyLookPrice("extras.lint_lbk")).toBe("kring");
    expect(studyLookPrice("head.vuurwerkhoed")).toBe("nieuwjaar");
    expect(studyLookPrice("top.bestaat")).toBeNull();
  });

  it("heeft in elk deel iets gratis, en enkel gehele prijzen, het praesidium, een kring of nieuwjaar", () => {
    for (const part of STUDY_LOOK_PARTS) {
      const prices = Object.values(STUDY_LOOK_ITEMS[part] as Record<string, number | "praesidium" | "kring" | "nieuwjaar">);
      if (part !== "head" && part !== "extras") expect(prices).toContain(0);
      for (const price of prices)
        expect(typeof price === "string" ? ["praesidium", "kring", "nieuwjaar"].includes(price) : Number.isInteger(price) && price >= 0).toBe(true);
    }
  });

  it("kent als kringlint elk stuk met \"kring\" en niets anders", () => {
    // Wie het krijgt, staat in de admin (`StudyKringSash`), niet hier.
    const kring = Object.entries(STUDY_LOOK_ITEMS.extras)
      .filter(([, price]) => price === "kring")
      .map(([name]) => `extras.${name}`);
    expect([...STUDY_KRING_SASH_KEYS].sort()).toEqual(kring.sort());
    expect(kring.length).toBeGreaterThan(0);
  });

  it("zet een lijst namen van een kring om naar één persoon per regel", () => {
    expect(onePerLine("1. Jan Peeters\n- An Janssens\nLotte De Smet, Tom Maes; Wout Claes").split("\n")).toEqual([
      "Jan Peeters",
      "An Janssens",
      "Lotte De Smet",
      "Tom Maes",
      "Wout Claes",
    ]);
    // Achternaam eerst, een r-nummer of een adres: dat is één persoon.
    expect(onePerLine("Van Campenhout, Stan")).toBe("Van Campenhout, Stan");
    expect(onePerLine("Jan Peeters, r0123456")).toBe("Jan Peeters, r0123456");
  });

  it("begint met een figuur die kan en niets kost", () => {
    expect(appStudyLookSchema.parse(STUDY_LOOK_DEFAULT)).toEqual(STUDY_LOOK_DEFAULT);
    expect(studyLookPaidKeys(STUDY_LOOK_DEFAULT)).toEqual([]);
    expect(Object.keys(STUDY_LOOK_DEFAULT).sort()).toEqual(Object.keys(appStudyLookSchema.shape).sort());
  });

  it("zegt welke stukken van een figuur iets kosten of exclusief zijn", () => {
    const mine = look({ top: "labojas", head: "pet", extras: ["koffie", "lint"], hairColor: "vtkgeel", beard: "kort" });
    expect(studyLookPaidKeys(mine).sort()).toEqual(
      ["extras.koffie", "extras.lint", "hairColor.vtkgeel", "head.pet", "top.labojas"].sort(),
    );
  });

  it("prijst in de winkel een stuk als look:<deel>.<naam>, en verkoopt geen praesidiumstuk", () => {
    expect(studyItemPrice("look:top.labojas")).toBe(120);
    expect(studyItemPrice("look:top.tshirt_wit")).toBe(0);
    expect(studyItemPrice("look:top.bestaat")).toBeNull();
    expect(studyItemPrice("look:extras.lint")).toBeNull();
    expect(studyItemPrice("look:extras.lint_industria")).toBeNull();
    expect(studyItemPrice("look:top.praesidiumtrui")).toBeNull();
    expect(studyItemPrice("top.labojas")).toBeNull();
    expect(studyItemPrice("avatar:raket")).toBe(300);
    expect(studyItemPrice("theme:gewoon")).toBe(0);
    // Je figuur aandoen is geen aankoop.
    expect(studyItemPrice("avatar:figuur")).toBeNull();
  });

  it("verkoopt een stuk met meer versies één keer, en elke versie is dan van jou", () => {
    for (const [base, names] of Object.entries(STUDY_LOOK_VARIANTS)) {
      const parsed = parseStudyLookKey(base);
      expect(parsed).not.toBeNull();
      const { part, name } = parsed!;
      expect(studyLookVariants(part, name)).toEqual([name, ...names]);
      for (const variant of names) {
        const key = studyLookKey(part, variant);
        expect(studyLookPrice(key)).toBe(studyLookPrice(base));
        expect(STUDY_LOOK_SAME[key]).toBe(base);
        expect(studyLookBase(part, variant)).toBe(name);
      }
      expect(studyLookBase(part, name)).toBe(name);
    }
    expect(valid(look({ top: "prinses_tule" }))).toBe(true);
    // De pet achterstevoren is geen versie: die heeft haar eigen tegel.
    expect(studyLookBase("head", "petachter")).toBe("petachter");
  });

  it("aanvaardt elk lichaam en elk stuk in zijn eigen deel", () => {
    expect(valid(look({ body: "vrouw", height: 0, build: 3, muscles: 2, skin: 9, hair: "pony", top: "kostuum" }))).toBe(
      true,
    );
    expect(valid(look({ body: "neutraal", extras: ["rugzak", "koffie", "lint"] }))).toBe(true);
  });

  it("weigert een stuk in het verkeerde deel, of een dat niet bestaat", () => {
    expect(valid(look({ top: "jeans" }))).toBe(false);
    expect(valid(look({ top: "bestaat" }))).toBe(false);
    expect(valid(look({ extras: ["labojas"] }))).toBe(false);
    expect(valid(look({ body: "kind" }))).toBe(false);
  });

  it("houdt de schalen binnen hun grenzen, in gehele stappen", () => {
    expect(valid(look({ height: 3, skin: 9, muscles: 2 }))).toBe(true);
    expect(valid(look({ height: 4 }))).toBe(false);
    expect(valid(look({ skin: 10 }))).toBe(false);
    expect(valid(look({ muscles: 3 }))).toBe(false);
    expect(valid(look({ build: -1 }))).toBe(false);
    expect(valid(look({ nose: 1.5 }))).toBe(false);
    expect(valid(look({ height: "2" }))).toBe(false);
  });

  it("laat enkel leeg wat leeg mag, zonder dubbele extra's en niets erbij", () => {
    expect(valid(look({ beard: null, glasses: null, head: null, extras: [] }))).toBe(true);
    expect(valid(look({ top: null }))).toBe(false);
    expect(valid(without(STUDY_LOOK_DEFAULT, "shoes"))).toBe(false);
    expect(valid(without(STUDY_LOOK_DEFAULT, "extras"))).toBe(false);
    expect(valid(look({ cape: "rood" }))).toBe(false);
    expect(valid(look({ extras: ["koffie", "koffie"] }))).toBe(false);
    expect(valid(look({ extras: Object.keys(STUDY_LOOK_ITEMS.extras).slice(0, STUDY_LOOK_MAX_EXTRAS + 1) }))).toBe(
      false,
    );
  });

  it("aanvaardt enkel een tekening van 20 bij 20 in de kleuren van het blad", () => {
    expect(isStudyDrawing(STUDY_DRAWING_EMPTY)).toBe(true);
    const last = (STUDY_DRAWING_PALETTE.length - 1).toString(36);
    expect(isStudyDrawing(`${last}a0`.padEnd(400, "4"))).toBe(true);
    expect(isStudyDrawing(STUDY_DRAWING_EMPTY.slice(1))).toBe(false);
    expect(isStudyDrawing(`${STUDY_DRAWING_PALETTE.length.toString(36)}`.padEnd(400, "4"))).toBe(false);
    expect(isStudyDrawing("A".padEnd(400, "4"))).toBe(false);
    expect(isStudyDrawing(null)).toBe(false);
    expect(studyItemPrice("avatar:tekening")).toBe(STUDY_DRAWING_PRICE);
    expect(appStudyShopSchema.parse({ drawing: STUDY_DRAWING_EMPTY, slot: 2 })).toEqual({ drawing: STUDY_DRAWING_EMPTY, slot: 2 });
    expect(appStudyShopSchema.parse({ drawing: null, slot: 0 })).toEqual({ drawing: null, slot: 0 });
    expect(appStudyShopSchema.safeParse({ drawing: STUDY_DRAWING_EMPTY, slot: 3 }).success).toBe(false);
    expect(appStudyShopSchema.parse({ avatar: "tekening", slot: 1 })).toEqual({ avatar: "tekening", slot: 1 });
    expect(readStudyDrawings(["", STUDY_DRAWING_EMPTY, "kapot", "te veel"])).toEqual([null, STUDY_DRAWING_EMPTY, null]);
    expect(readStudyDrawings(undefined)).toEqual([null, null, null]);
  });

  it("koopt een sleutel of een lijst zonder dubbele, en aanvaardt je figuur als avatar", () => {
    expect(appStudyShopSchema.parse({ buy: "avatar:raket" })).toEqual({ buy: "avatar:raket" });
    expect(appStudyShopSchema.parse({ buy: ["look:top.labojas", "look:shoes.geel", "look:top.labojas"] })).toEqual({
      buy: ["look:top.labojas", "look:shoes.geel"],
    });
    expect(appStudyShopSchema.safeParse({ buy: [] }).success).toBe(false);
    expect(
      appStudyShopSchema.safeParse({ buy: Array.from({ length: 61 }, (_, index) => `look:x.${index}`) }).success,
    ).toBe(false);
    expect(appStudyShopSchema.parse({ avatar: "figuur" })).toEqual({ avatar: "figuur" });
    expect(appStudyShopSchema.parse({ avatar: null })).toEqual({ avatar: null });
    expect(appStudyShopSchema.parse({ look: STUDY_LOOK_DEFAULT })).toEqual({ look: STUDY_LOOK_DEFAULT });
  });

  it("zegt wat er misloopt voor de databank eraan te pas komt", async () => {
    // `prisma` is hier leeg: wat tot daar raakt, zou falen met een andere fout.
    await expect(saveStudyLook("u1", look({ top: "jeans" }))).rejects.toThrow(new StudyShopError("BAD_LOOK"));
    await expect(saveStudyLook("u1", null)).rejects.toThrow(new StudyShopError("BAD_LOOK"));
    await expect(buyStudyItem("u1", ["look:top.labojas", "look:top.bestaat"])).rejects.toThrow(
      new StudyShopError("UNKNOWN_ITEM"),
    );
    await expect(buyStudyItem("u1", "look:extras.lint")).rejects.toThrow(new StudyShopError("UNKNOWN_ITEM"));
    // Enkel wat gratis is: er valt niets te kopen.
    await expect(buyStudyItem("u1", ["look:top.tshirt_wit", "theme:gewoon"])).resolves.toBeUndefined();
  });

  it("leest een bewaarde figuur, en vult aan wat niet meer bestaat", () => {
    expect(readStudyLook(null)).toBeNull();
    expect(readStudyLook(undefined)).toBeNull();
    expect(readStudyLook("figuur")).toBeNull();
    expect(readStudyLook([STUDY_LOOK_DEFAULT])).toBeNull();
    const mine = look({ body: "vrouw", hair: "pony", top: "labojas", glasses: "rond", extras: ["koffie", "rugzak"] });
    expect(readStudyLook(mine)).toEqual(mine);
    // Een stuk dat er niet meer is, een schaal die korter werd, een veld dat ontbreekt en een dat niet meer bestaat.
    const older = without(mine, "glasses");
    expect(
      readStudyLook({ ...older, top: "bestaat", height: 9, cape: "rood", extras: ["koffie", "weg", "koffie"] }),
    ).toEqual({
      ...mine,
      top: STUDY_LOOK_DEFAULT.top,
      height: STUDY_LOOK_DEFAULT.height,
      glasses: STUDY_LOOK_DEFAULT.glasses,
      extras: ["koffie"],
    });
  });
});

describe("varianten van een avatar", () => {
  it("kent bij elke stijl de gewone avatar, en geen verzonnen stijl", () => {
    expect(studyAvatarBase("panda")).toBe("panda");
    expect(studyAvatarBase("panda.bamboe")).toBe("panda");
    expect(studyAvatarBase("panda.gluurt")).toBe("panda");
    expect(studyAvatarBase("panda.draak")).toBeNull();
    expect(studyAvatarBase("raket.bamboe")).toBeNull();
    expect(studyAvatarVariants("panda")).toEqual(["panda", "panda.bamboe", "panda.gluurt"]);
    expect(studyAvatarVariants("raket")).toEqual(["raket", "raket.maan", "raket.start", "raket.karton"]);
    expect(studyAvatarVariants("bestaat-niet")).toEqual(["bestaat-niet"]);
    expect(studyAvatarBase("eend.cowboy")).toBe("eend");
    expect(studyAvatarBase("eendvrouw.koning")).toBe("eendvrouw");
    expect(studyAvatarBase("woerd.cowboy")).toBeNull();
  });

  it("heeft bij elke avatar andere stijlen, ook bij de verdiende, en van geen andere", () => {
    const keys = [...STUDY_AVATARS, ...STUDY_EARNED_AVATARS].map((avatar) => avatar.key as string);
    expect(Object.keys(STUDY_AVATAR_VARIANTS).sort()).toEqual([...keys].sort());
    for (const styles of Object.values(STUDY_AVATAR_VARIANTS)) expect(new Set(styles).size).toBe(styles.length);
  });

  it("verkoopt elke stijl apart, voor dezelfde prijs, en de gewone voor haar eigen prijs", () => {
    for (const base of Object.keys(STUDY_AVATAR_VARIANTS)) {
      for (const style of studyAvatarVariants(base).slice(1)) expect(studyItemPrice(`avatar:${style}`)).toBe(STUDY_AVATAR_VARIANT_PRICE);
    }
    expect(STUDY_AVATAR_VARIANT_PRICE).toBe(200);
    expect(studyItemPrice("avatar:panda")).toBe(150);
    expect(studyItemPrice("avatar:panda.draak")).toBeNull();
    // Van een verdiende avatar koop je enkel de stijlen.
    expect(studyItemPrice("avatar:bibliothecaris")).toBeNull();
    expect(studyItemPrice("avatar:bibliothecaris.kar")).toBe(STUDY_AVATAR_VARIANT_PRICE);
  });

  it("heeft elke avatar maar een keer", () => {
    expect(new Set(STUDY_AVATARS.map((avatar) => avatar.key)).size).toBe(STUDY_AVATARS.length);
  });
});
