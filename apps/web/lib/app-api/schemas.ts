import { z } from "zod";

import {
  APP_PUSH_TOKEN_PATTERN,
  STUDY_DRAWING_SLOTS,
  STUDY_EXAM_MESSAGE_MAX,
  STUDY_EXAM_QUESTION_MAX,
  STUDY_EXAM_RECALL_QUESTIONS,
  STUDY_LOOK_BODIES,
  STUDY_LOOK_ITEMS,
  STUDY_LOOK_MAX_EXTRAS,
  STUDY_PHOTO_MAX,
  STUDY_MAX_TASKS,
  STUDY_NOTE_FLOWERS,
  STUDY_WALL_BATCH,
  STUDY_POMODOROS,
  STUDY_VISITORS,
  studyBuildingMinutes,
  studyLandmarkSeconds,
  type AppStudyLook,
  type AppStudyLookPart,
  type AppStudyPhotoRequest,
} from "./contract";

/**
 * De zod-schema's voor wat de app naar de server stuurt.
 *
 * Staan bewust náást `contract.ts` en niet erin: dat bestand wordt letterlijk
 * naar de app-repo gekopieerd, en de app heeft geen enkele reden om een
 * validatiebibliotheek mee te slepen voor een contract dat ze enkel leest.
 * De vormen die allebei de kanten kennen (het patroon van een pushtoken) staan
 * in `contract.ts` en worden hier hergebruikt, zodat er één definitie is.
 */

export const appPushPlatformSchema = z.enum(["ios", "android"]);

export const appPushTokenSchema = z
  .string()
  .trim()
  .min(10)
  .max(256)
  .regex(APP_PUSH_TOKEN_PATTERN, "Geen geldig Expo-pushtoken");

export const appPushRegisterSchema = z.object({
  token: appPushTokenSchema,
  platform: appPushPlatformSchema,
  appVersion: z.string().trim().max(32).optional(),
  locale: z.enum(["nl", "en"]).optional(),
});

export const appPushUnregisterSchema = z.object({ token: appPushTokenSchema });

/**
 * Een bestelling bij het Theokot.
 *
 * De grenzen hier zijn ruw en dienen enkel om onzin tegen te houden voor het de
 * database raakt; de echte regels (hoeveel per bestelling, hoeveel broodjes van
 * de week, wat er nog in voorraad is) staan in `validateOrderLines` en in de
 * transactie van `placeOrder`. Die twee mogen niet uit elkaar lopen, dus wordt
 * hier bewust niets van overgeschreven.
 */
export const appTheokotOrderSchema = z.object({
  sessionId: z.string().min(1).max(64),
  lines: z
    .array(
      z.object({
        sessionItemId: z.string().min(1).max(64),
        quantity: z.number().int().min(0).max(99),
      }),
    )
    .min(1)
    .max(50),
});

export const appTheokotCancelSchema = z.object({ orderId: z.string().min(1).max(64) });

const theokotLinesSchema = z
  .array(
    z.object({
      sessionItemId: z.string().min(1).max(64),
      quantity: z.number().int().min(0).max(99),
    }),
  )
  .max(50);

/** Een reservatie aanpassen; de regels staan in `updateOrder`. */
export const appTheokotUpdateSchema = z.object({
  orderId: z.string().min(1).max(64),
  lines: theokotLinesSchema.min(1),
});

/** Na de deadline vrijgeven; zonder `lines` alles. De regels staan in `releaseOrder`. */
export const appTheokotReleaseSchema = z.object({
  orderId: z.string().min(1).max(64),
  lines: theokotLinesSchema.optional(),
});

export const appTheokotTakeoverSchema = z.object({ sessionItemId: z.string().min(1).max(64) });

/**
 * Antwoorden op een peiling. Ruwe grenzen; welke waarde bij welke vraag mag,
 * beslist `parsePollAnswers`, net als voor het formulier op de site.
 */
export const appPollAnswerSchema = z.object({
  pollId: z.string().min(1).max(64),
  answers: z.record(z.string().min(1).max(64), z.string().max(4000)),
});

/** Een Alma-gerecht scoren (`/api/app/v1/alma/score`); 0 wist je score. */
export const appAlmaRatingSchema = z.object({
  restaurant: z.enum(["alma-3", "alma-quadrivium", "de-moete", "esat2", "alma-1", "alma-2", "alma-gasthuisberg"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dishId: z.string().min(1).max(32),
  score: z.number().int().min(0).max(5),
});

// -----------------------------------------------------------------------------
// Samen blokken
// -----------------------------------------------------------------------------

/**
 * Het vak is vrij ingetikt en dus rommelig; dat is de bedoeling. Mensen blokken
 * ook voor dingen die niet in de cursusdienst staan, en een keuzelijst zou hen
 * dwingen te liegen. Enkel de lengte wordt begrensd.
 */
const studySubjectSchema = z.string().trim().max(60).optional();

const studyTasksSchema = z
  .array(z.object({ text: z.string().trim().min(1).max(120), done: z.boolean() }))
  .max(STUDY_MAX_TASKS);

/** De toegelaten apps bij het slot: namen op Android, enkel een aantal op een iPhone. */
const studyAllowedAppsSchema = {
  allowedApps: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
  allowedAppCount: z.number().int().min(0).max(500).optional(),
};

export const appStudyStartSchema = z.object({
  subject: studySubjectSchema,
  subjectHidden: z.boolean().optional(),
  locked: z.boolean().optional(),
  /** Zonder `mode` (een oudere app, Burgieclan) is het een stopwatch. */
  mode: z.enum(["timer", "stopwatch", "pomodoro"]).optional(),
  building: z
    .string()
    .refine((key) => studyBuildingMinutes(key) !== null)
    .optional(),
  /** De index in `STUDY_POMODOROS`. */
  pomodoro: z.number().int().min(0).max(STUDY_POMODOROS.length - 1).optional(),
  /** Bij een pomodoro: de pauze zelf nemen in plaats van na elk werkblok (intake #43). */
  manualBreaks: z.boolean().optional(),
  /**
   * De duur die de app bij het gebouw toonde (sinds 18 december 2026). Zonder is het een oudere
   * app, die de duur van voor die dag toont (`studyStartMinutes`).
   */
  minutes: z.number().int().min(1).max(24 * 60).optional(),
  tasks: studyTasksSchema.optional(),
  ...studyAllowedAppsSchema,
});

export const appStudyTasksSchema = z.object({ buildId: z.string().max(60), tasks: studyTasksSchema });

const studyShopItemSchema = z.string().max(60);

/**
 * `AppStudyShopInput`. Of iets bestaat en of je figuur kan, zeggen `buyStudyItem`
 * (`UNKNOWN_ITEM`) en `saveStudyLook` (`BAD_LOOK`) in `studyCity.ts`: dat zijn codes
 * die de app kent, en een gewone `INVALID_REQUEST` zegt niet wat er misliep.
 */
export const appStudyShopSchema = z.union([
  z.object({
    buy: z.union([
      studyShopItemSchema,
      // Alles of niets; twee keer hetzelfde in de lijst is één keer.
      z
        .array(studyShopItemSchema)
        .min(1)
        .max(60)
        .transform((items) => [...new Set(items)]),
    ]),
  }),
  z.object({
    avatar: z.string().max(40).nullable(),
    /** Welke tekening, bij `avatar: "tekening"`. */
    slot: z.number().int().min(0).max(STUDY_DRAWING_SLOTS - 1).optional(),
  }),
  z.object({ theme: z.string().max(40) }),
  // Voor `look`, want `z.unknown()` aanvaardt ook een ontbrekende `look`. Of de tekening
  // kan, zegt `saveStudyDrawing` (`BAD_DRAWING`).
  z.object({
    drawing: z.string().max(1000).nullable(),
    slot: z.number().int().min(0).max(STUDY_DRAWING_SLOTS - 1),
  }),
  z.object({ gift: z.string().max(60), wear: z.boolean() }),
  z.object({ look: z.unknown() }),
]);

// ── Je figuur ───────────────────────────────────────────────────────────────

const studyLookStep = (max: number) => z.number().int().min(0).max(max);

/** Een naam uit `STUDY_LOOK_ITEMS` voor dit deel, en niets anders. */
const studyLookName = (part: AppStudyLookPart) =>
  z.string().refine((name) => Object.prototype.hasOwnProperty.call(STUDY_LOOK_ITEMS[part], name), `Geen ${part}.`);

/**
 * Een figuur (`AppStudyLook`): alles moet erin staan, een deel is enkel leeg
 * (`null`) waar dat mag, en er komt niets bij. Of de stukken van jou zijn, zegt
 * `saveStudyLook`.
 */
export const appStudyLookSchema = z.strictObject({
  body: z.enum(STUDY_LOOK_BODIES),
  height: studyLookStep(3),
  build: studyLookStep(3),
  muscles: studyLookStep(2),
  skin: studyLookStep(9),
  brows: studyLookStep(2),
  nose: studyLookStep(2),
  mouth: studyLookStep(2),
  jaw: studyLookStep(2),
  freckles: studyLookStep(2),
  eyes: studyLookName("eyes"),
  hair: studyLookName("hair"),
  hairColor: studyLookName("hairColor"),
  beard: studyLookName("beard").nullable(),
  glasses: studyLookName("glasses").nullable(),
  top: studyLookName("top"),
  bottom: studyLookName("bottom"),
  shoes: studyLookName("shoes"),
  head: studyLookName("head").nullable(),
  extras: z
    .array(studyLookName("extras"))
    .max(STUDY_LOOK_MAX_EXTRAS)
    .refine((extras) => new Set(extras).size === extras.length, "Twee keer hetzelfde."),
}) satisfies z.ZodType<AppStudyLook>;

/** De groepsfoto: enkel figuren, en per lid hoogstens wie het de hand geeft. */
export const appStudyPhotoSchema = z.object({
  members: z
    .array(z.object({ look: appStudyLookSchema, hand: z.number().int().min(0).max(STUDY_PHOTO_MAX).optional() }))
    .min(1)
    .max(STUDY_PHOTO_MAX),
}) satisfies z.ZodType<AppStudyPhotoRequest>;

export const appStudyLandmarkSchema = z.object({
  landmark: z
    .string()
    .refine((key) => studyLandmarkSeconds(key) !== null)
    .nullable(),
});

export const appStudyFreeDaySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

export const appStudyCitySchema = z.object({
  periode: z.enum(["dag", "week", "maand", "jaar"]),
  terug: z.coerce.number().int().min(0).max(400),
});

export const appStudyVisitorSchema = z.object({ key: z.enum(STUDY_VISITORS) });

export const appStudyBoardSchema = z.object({
  periode: z.enum(["dag", "week", "maand"]),
  terug: z.coerce.number().int().min(0).max(400),
});

/** Het eiland van een groep: ook de lopende periode (het semester of de blok), enkel met `terug=0`. */
export const appStudyGroupCitySchema = z.object({
  periode: z.enum(["dag", "week", "maand", "periode"]),
  terug: z.coerce.number().int().min(0).max(400),
  /** Elk gebouw, voor de archipel (21 december 2026); zonder hoogstens `STUDY_GROUP_CITY_MAX`. */
  alle: z.enum(["0", "1"]).optional(),
});

/** Een keer gaan zitten inkorten: de nieuwe netto duur, minstens een minuut. */
export const appStudySittingSchema = z.union([
  z.object({ startedAt: z.string().datetime({ offset: true }), endedAt: z.string().datetime({ offset: true }) }),
  z.object({ seconds: z.number().int().min(60) }),
  z.object({ building: z.string().min(1).max(40) }),
  z.object({ overtime: z.string().min(1).max(40).nullable() }),
  // Achteraf een vak geven (16 december 2026); leeg haalt het weg.
  z.object({ subject: z.string().trim().max(60) }),
]);

/** Een gebouw op je eiland van plaats wisselen (26 december 2026). */
export const appStudyBuildSchema = z.object({ swapWith: z.string().min(1).max(60) });

/** Of je in het algemene klassement van Spelen staat. */
export const appSpelEveryoneSchema = z.object({ hidden: z.boolean() });

export const appStudyNudgeSchema = z.union([
  z.object({ kind: z.literal("pause") }),
  z.object({ kind: z.enum(["cheer", "nudge"]), userId: z.string().max(60) }),
]);

/** Succes wensen voor een examen; zonder berichtje het standaardbericht. */
export const appStudyExamWishSchema = z.object({
  examId: z.string().min(1).max(60),
  message: z.string().trim().max(STUDY_EXAM_MESSAGE_MAX).nullable().optional(),
});

/** Of je groepen je examens zien. */
export const appStudyExamShareSchema = z.object({ share: z.boolean() });

/**
 * Je examens zoals Burgieclan ze toont, vanuit de Blokken-tab daar: wie ze enkel op de site
 * van Burgieclan invult, laat zijn planning nooit langs vtk.be komen. Enkel je eigen examens.
 */
export const appStudyExamCopySchema = z.object({
  exams: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        subject: z.string().max(300),
        subjectLabel: z.string().max(200),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        time: z.string().max(5).nullable(),
        duration: z.number().int().min(0).max(1440).nullable().optional(),
      }),
    )
    .max(80),
});

/** "Wat vroegen ze?"; of het echt vragen zijn, zegt `studyExamRecall.ts` met een eigen code. */
export const appStudyExamRecallSchema = z.object({
  questions: z.array(z.string().max(STUDY_EXAM_QUESTION_MAX * 10)).min(1).max(STUDY_EXAM_RECALL_QUESTIONS + 5),
  courseId: z.number().int().positive().max(999_999_999).optional(),
});

/** Iets achterlaten op het eiland van een groepsgenoot; de tekst enkel bij een briefje. */
export const appStudyNoteSchema = z.object({
  kind: z.enum(["bloem", "tekening", "briefje"]),
  text: z.string().max(400).optional(),
  drawing: z.string().max(1000).optional(),
  flower: z.number().int().min(0).max(STUDY_NOTE_FLOWERS - 1).optional(),
});

/** Pixels op de muur van een groep; de plaats telt vanaf het midden. */
export const appStudyWallSchema = z.object({
  pixels: z
    .array(z.object({ x: z.number().int().min(-1000).max(1000), y: z.number().int().min(-1000).max(1000), color: z.number().int().min(0).max(99) }))
    .min(1)
    .max(STUDY_WALL_BATCH),
});

export const appStudyActionSchema = z.object({
  action: z.enum(["pause", "resume", "heartbeat", "skipBreak", "countAway"]),
  subject: studySubjectSchema,
  subjectHidden: z.boolean().optional(),
  locked: z.boolean().optional(),
  lockLostAt: z.string().datetime().optional(),
  /** Wanneer het gebeurde en aan welk gebouw, als de app het zonder netwerk deed (`actionMoment`). */
  at: z.string().datetime().optional(),
  build: z.string().max(60).optional(),
  ...studyAllowedAppsSchema,
});

/** Een pauze die je vergat terwijl je teller nog loopt (`AppStudyForgottenBreak`). */
export const appStudyForgottenBreakSchema = z.object({
  action: z.literal("forgotBreak"),
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
});

export const appStudyGroupCreateSchema = z.object({ name: z.string().trim().min(2).max(40) });

export const appStudyGroupJoinSchema = z.object({ code: z.string().trim().min(4).max(16) });

export const appStudyGroupUpdateSchema = z.object({
  name: z.string().trim().min(2).max(40).optional(),
  /** `null` haalt het groepsdoel weg. */
  weeklyGoalMinutes: z.number().int().min(60).max(1_000_000).nullable().optional(),
});

export const appStudyGoalSchema = z.object({
  dailyGoalMinutes: z.number().int().min(15).max(1440).optional(),
  /** `null` haalt het weekdoel weg. */
  weeklyGoalMinutes: z.number().int().min(60).max(10_080).nullable().optional(),
});

/** De vakken onder "Waaraan werk je?"; `cleanSubjects` kuist ze daarna nog op. */
export const appStudySubjectsSchema = z.object({
  subjects: z.array(z.string().max(200)).max(50),
});

/**
 * De planning van Burgieclan (`AppPlanningOperation`). Burgieclan valideert
 * alles zelf nog eens; dit houdt enkel een onzinnige body weg voor hij de deur
 * uit gaat.
 */
const planningId = z.string().min(1).max(255);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** "course:<id>" of "name:<naam>", zoals de sleutels in `subjects`. */
const planningSubject = z.string().trim().min(1).max(210);
const planningExamInput = z.object({
  subject: planningSubject,
  date: isoDate,
  time: hhmm.nullable(),
  // Minuten, null voor drie uur; weggelaten laat Burgieclan staan wat er was.
  duration: z.number().int().min(15).max(720).nullable().optional(),
});
const planningTaskInput = z
  .object({ date: isoDate, subject: planningSubject.nullable(), title: z.string().trim().max(200) })
  .refine((task) => task.subject !== null || task.title !== "", { message: "Een taak heeft een vak of een titel." });

/** Een privé item: een titel, en een begin en einde op dezelfde dag tenzij het de hele dag duurt. */
const planningPersonalInput = z
  .object({
    title: z.string().trim().min(1).max(200),
    location: z.string().trim().max(200).nullable(),
    note: z.string().trim().max(2000),
    date: isoDate,
    allDay: z.boolean(),
    start: hhmm.nullable(),
    end: z.union([hhmm, z.literal("24:00")]).nullable(),
  })
  .refine((item) => item.allDay || (item.start !== null && item.end !== null && item.end > item.start), {
    message: "Een item heeft een begin en een einde dat erna ligt.",
  });

export const appPlanningOperationSchema = z.discriminatedUnion("op", [
  z.object({ op: z.enum(["done", "hide", "mandatory"]), uid: planningId, value: z.boolean() }),
  z.object({ op: z.literal("keepOnly"), uid: planningId }),
  z.object({ op: z.literal("addRule"), uid: planningId, action: z.enum(["hide", "mandatory"]) }),
  z.object({ op: z.literal("removeRule"), id: z.string().min(1).max(32) }),
  z.object({ op: z.literal("itemDone"), id: z.string().min(1).max(32), value: z.boolean() }),
  z.object({ op: z.literal("deleteItem"), id: z.string().min(1).max(32) }),
  z.object({
    op: z.literal("addItem"),
    item: z.object({
      subject: z.string().min(1).max(255),
      kind: z.enum(["deadline", "mandatory"]),
      title: z.string().trim().min(1).max(200),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      time: hhmm.nullable(),
      end: hhmm.nullable(),
      note: z.string().max(2000),
    }),
  }),
  z.object({ op: z.enum(["addVtkEvent", "removeVtkEvent"]), vtkEventId: z.string().min(1).max(64) }),
  // De blokkalender. Burgieclan kijkt het vak na ("course:<id>" moet bestaan).
  z.object({ op: z.literal("addExam"), exam: planningExamInput }),
  z.object({ op: z.literal("updateExam"), id: planningId, exam: planningExamInput }),
  z.object({ op: z.literal("deleteExam"), id: planningId }),
  z.object({ op: z.literal("addTask"), task: planningTaskInput }),
  z.object({ op: z.literal("updateTask"), id: planningId, task: planningTaskInput }),
  z.object({ op: z.literal("deleteTask"), id: planningId }),
  z.object({ op: z.literal("taskDone"), id: planningId, value: z.boolean() }),
  z.object({ op: z.literal("catchUp"), date: isoDate }),
  z.object({ op: z.literal("freeDay"), date: isoDate, value: z.boolean() }),
  // Je eigen privé items, op vtk.be.
  z.object({ op: z.literal("addPersonal"), item: planningPersonalInput }),
  z.object({ op: z.literal("updatePersonal"), id: planningId, item: planningPersonalInput }),
  z.object({ op: z.literal("deletePersonal"), id: planningId }),
  // Lessen van vrienden, ook op vtk.be.
  z.object({ op: z.literal("addFriendLesson"), friendId: planningId, uid: planningId, weekly: z.boolean() }),
  z.object({ op: z.literal("removeFriendLesson"), id: planningId, uid: planningId.nullable() }),
]);

/** De inhoud van een gescande vriendencode. */
export const appFriendAddSchema = z.object({ code: z.string().trim().min(1).max(500) });
export const appFriendRequestSchema = z.object({ ref: z.string().trim().min(1).max(500) });
export const appFriendAnswerSchema = z.object({ accept: z.boolean() });

export const appPlanningSubscriptionSchema = z.object({ icsUrl: z.string().trim().min(1).max(1000) });

/**
 * Een gebruiksrapport van de app (`AppUsageReport`). Ruim begrensd: dit is
 * statistiek, en een rapport dat er net naast zit, wordt liever ingekort dan
 * geweigerd. Wat niet past, valt weg in `lib/app-api/usage.ts`.
 */
const shortText = (max: number) => z.string().trim().max(max);
export const appUsageReportSchema = z.object({
  installId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  platform: z.enum(["ios", "android"]),
  osVersion: shortText(40).nullable().catch(null),
  deviceModel: shortText(80).nullable().catch(null),
  appVersion: shortText(40).nullable().catch(null),
  runtimeVersion: shortText(60).nullable().catch(null),
  updateId: shortText(64).nullable().catch(null),
  channel: shortText(40).nullable().catch(null),
  expoGo: z.boolean().catch(false),
  locale: z.enum(["nl", "en"]).catch("nl"),
  pushEnabled: z.boolean().nullable().catch(null),
  sessionId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  sessionStartedAt: z.string().datetime({ offset: true }),
  activeSeconds: z.number().int().min(0).max(86_400).catch(0),
  screens: z
    .array(z.object({ screen: shortText(80).min(1), tab: shortText(20).nullable(), views: z.number().int().min(1).max(10_000) }))
    .max(200)
    .catch([]),
  events: z
    .array(z.object({ kind: z.string().regex(/^[a-z0-9_:.-]{1,40}$/), at: z.string().datetime({ offset: true }) }))
    .max(200)
    .catch([]),
});

// ── Spelen ──────────────────────────────────────────────────────────────────

export const appQuizAnswerSchema = z.object({
  /** De quiz van deze dag; een antwoord na middernacht hoort nog bij de quiz waarmee je begon. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  index: z.number().int().min(0).max(49),
  /** `-1`: de tijd was op. */
  choice: z.number().int().min(-1).max(3),
});

export const appGameScoreSchema = z.object({
  game: z.string().trim().min(1).max(40),
  score: z.number().int().min(0).max(100_000_000),
});

export const appDuelCreateSchema = z.object({
  game: z.string().trim().min(1).max(40),
  friendId: z.string().trim().min(1).max(100),
  seed: z.number().int().min(0).max(2_147_483_647),
  score: z.number().int().min(0).max(100_000_000),
});

export const appDuelPlaySchema = z.object({
  score: z.number().int().min(0).max(100_000_000),
});
