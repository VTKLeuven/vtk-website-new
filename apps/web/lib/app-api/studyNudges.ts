import "server-only";

import { prisma } from "@vtk/db";

import type {
  AppLocale,
  AppStudyNudgeErrorCode,
  AppStudyNudgeKind,
  AppStudyNudgeResult,
  AppStudyBreakRequest,
  AppStudyBreakErrorCode,
} from "@/lib/app-api/contract";
import { usersWantingTopic } from "@/lib/app-api/notificationPrefs";
import type { PushMessage } from "@/lib/app-api/push";
import { STUDY_SESSION_BUILD_INCLUDE, isLive, openSessionOf } from "@/lib/app-api/study";
import { StudyGroupError, groupMemberIds, visitorNames } from "@/lib/app-api/studyGroups";
import { sendNamedPush } from "@/lib/app-api/studyNamedPush";
import { STUDY_BREAK_OPEN_MS, pauseById, pauseGroupId } from "@/lib/app-api/studyPauses";
import { brusselsMinutesOfDay, brusselsYMD, ymdKey } from "@/lib/brussels";

/**
 * Berichten tussen groepsgenoten in Samen blokken: samen pauze nemen, iemand
 * aanmoedigen, en "Zou jij niet moeten studeren?".
 *
 * Een bericht dat een ander op jouw telefoon zet, moet begrensd zijn, anders zet
 * iedereen het uit (dat gebeurde met het bericht bij het starten, december 2026):
 *
 * - aanmoedigen en porren: één per dag per persoon van dezelfde persoon;
 * - porren: hoogstens drie per dag bij wie het ontvangt, en niet 's avonds laat of
 *   's nachts;
 * - een pauze voorstellen: één per halfuur per groep, ook wie zelf niet bezig is (in de
 *   praesidiumgroep wel enkel wie bezig is, en niet in de groep met al je vrienden);
 * - uit de praesidiumgroep komt het enkel bij wie `study.praesidium` aan laat: daar zit je
 *   vanzelf in en niet omdat je het vroeg, dus je moet het kunnen uitzetten. Standaard aan
 *   sinds 12 december 2026; toen het standaard uit stond, kwam er bijna geen por aan.
 *
 * De unieke `slot` van `StudyNudge` is de grens zelf, zodat twee tikken tegelijk
 * geen twee berichten geven.
 */

const PAUSE_WINDOW_MS = 30 * 60 * 1000;
const NUDGES_PER_DAY = 3;
const NUDGE_FROM_HOUR = 9;
const NUDGE_TO_HOUR = 21;

export class StudyNudgeError extends Error {
  constructor(readonly code: AppStudyNudgeErrorCode) {
    super(code);
    this.name = "StudyNudgeError";
  }
}

const TOPICS = { pause: "study.pause", cheer: "study.cheer", nudge: "study.nudge" } as const;

/** Waar een melding over een vraag om pauze heen gaat: wie er komt, en de knop "Ik kom eraan!". */
export function pausePath(pauseId: string): string {
  return `/studies/pauze/${pauseId}`;
}

export function nudgeMessage(kind: AppStudyNudgeKind, sender: string, locale: AppLocale = "nl", pauseId?: string): PushMessage {
  const en = locale === "en";
  const path = "/studies?tab=blokken";
  if (kind === "pause")
    return {
      title: en ? `${sender} asks for a break` : `${sender} vraagt om pauze te nemen`,
      // Het pauzescherm toont wie er al komt, en daar duid je zelf aan dat je komt.
      body: en ? "See who is coming." : "Kijk wie er allemaal komt.",
      path: pauseId ? pausePath(pauseId) : path,
    };
  if (kind === "cheer") return { title: en ? `${sender} is cheering you on` : `${sender} moedigt je aan`, body: en ? "Keep going a little longer." : "Nog even volhouden.", path };
  // `por=1`: de app toont bij de tik eerst de kat ("Lock in bro", 29 december 2026). Een oudere
  // app kent de parameter niet en opent gewoon Blokken; daarom geen eigen pad.
  const nudgePath = `${path}&por=1`;
  return en
    ? { title: "Shouldn't you be studying? 🤨", body: `${sender} is wondering.`, path: nudgePath }
    : { title: "Zou jij niet moeten studeren? 🤨", body: `Vraagt ${sender} zich af.`, path: nudgePath };
}

/** Naar wie pauze vroeg, zodra iemand "Ik kom eraan!" aanduidt. */
export function comingMessage(name: string, groupName: string, pauseId: string, locale: AppLocale): PushMessage {
  const en = locale === "en";
  return {
    title: en ? `${name} is coming` : `${name} komt eraan`,
    body: en ? `For the break you asked for in ${groupName}.` : `Voor de pauze die je vroeg in ${groupName}.`,
    path: pausePath(pauseId),
  };
}

async function isStudying(userId: string, now: Date): Promise<boolean> {
  const session = await openSessionOf(userId);
  return session !== null && isLive(session, now);
}

export async function sendStudyNudge(
  userId: string,
  groupId: string,
  input: { kind: "pause" } | { kind: "cheer" | "nudge"; userId: string },
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyNudgeResult> {
  const group = await groupMemberIds(userId, groupId, locale);
  // De groep met al je vrienden is voor elk van hen een andere: wie jouw vraag om pauze
  // krijgt, vindt ze in zijn eigen groep niet terug en kan er niet op antwoorden.
  if (group.kind === "allFriends" && input.kind === "pause") throw new StudyNudgeError("NOT_FOUND");
  const others = group.members.filter((id) => id !== userId);
  const sender = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  const day = ymdKey(brusselsYMD(now));

  let receivers: string[];
  let slot: string;
  let toId: string | null = null;
  if (input.kind === "pause") {
    // Sinds 16 december 2026 ook wie niet bezig is of zelf pauzeert: net wie pauze neemt,
    // zoekt gezelschap, en een knop die enkel tijdens het opnemen bestond, vond een lid
    // averechts. De grens van één per halfuur per groep blijft. In de praesidiumgroep
    // blijft het voor wie bezig is, zoals daar ook enkel wie bezig is het krijgt.
    if (group.kind === "praesidium" && !(await isStudying(userId, now))) throw new StudyNudgeError("NOT_STUDYING");
    receivers = others;
    // De praesidiumgroep telt zestig mensen die zich er niet voor opgaven: daar
    // enkel wie nu zelf bezig is.
    if (group.kind === "praesidium") {
      const open = await prisma.studySession.findMany({
        where: { userId: { in: others }, endedAt: null },
        include: STUDY_SESSION_BUILD_INCLUDE,
      });
      receivers = [...new Set(open.filter((session) => isLive(session, now)).map((session) => session.userId))];
    }
    slot = `pause:${groupId}:${Math.floor(now.getTime() / PAUSE_WINDOW_MS)}`;
  } else {
    toId = input.userId;
    if (!others.includes(toId)) throw new StudyNudgeError("NOT_FOUND");
    const busy = await isStudying(toId, now);
    if (input.kind === "cheer" && !busy) throw new StudyNudgeError("NOT_STUDYING");
    if (input.kind === "nudge") {
      if (busy) throw new StudyNudgeError("IS_STUDYING");
      const hour = brusselsMinutesOfDay(now) / 60;
      if (hour < NUDGE_FROM_HOUR || hour >= NUDGE_TO_HOUR) throw new StudyNudgeError("QUIET_HOURS");
      const received = await prisma.studyNudge.count({
        where: { toId, kind: "nudge", slot: { endsWith: `:${day}` } },
      });
      if (received >= NUDGES_PER_DAY) throw new StudyNudgeError("ENOUGH_TODAY");
    }
    receivers = [toId];
    slot = `${input.kind}:${userId}:${toId}:${day}`;
  }

  // Voor de grens hieronder: een bericht dat niemand wil, mag er geen opgebruiken die
  // je in een gewone groep met dezelfde persoon nog nodig hebt.
  if (group.kind === "praesidium") {
    receivers = await usersWantingTopic(receivers, "study.praesidium");
    if (receivers.length === 0) return { sent: 0 };
  }

  let nudgeId: string;
  try {
    nudgeId = (await prisma.studyNudge.create({ data: { fromId: userId, toId, groupId, kind: input.kind, slot, createdAt: now }, select: { id: true } })).id;
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw new StudyNudgeError("TOO_SOON");
    throw error;
  }

  const pauseId = input.kind === "pause" ? nudgeId : undefined;
  const wanting = await usersWantingTopic(receivers, TOPICS[input.kind]);
  const outcome = await sendNamedPush(wanting, { id: userId, name: sender?.name }, "Iemand uit je groep", (name, receiverLocale) =>
    nudgeMessage(input.kind, name, receiverLocale, pauseId),
  );
  return { sent: outcome.sent > 0 ? wanting.length : 0, ...(pauseId ? { pauseId } : {}) };
}

export class StudyPauseError extends Error {
  constructor(readonly code: AppStudyBreakErrorCode) {
    super(code);
    this.name = "StudyPauseError";
  }
}

/** Een vraag en de groep waarin ze viel, voor wie nu in die groep zit; anders bestaat ze niet. */
async function pauseInGroupOf(userId: string, id: string, locale: AppLocale) {
  const row = await pauseGroupId(id);
  if (!row) throw new StudyPauseError("NOT_FOUND");
  try {
    const group = await groupMemberIds(userId, row.groupId, locale);
    return { ...row, group };
  } catch (error) {
    if (error instanceof StudyGroupError) throw new StudyPauseError("NOT_FOUND");
    throw error;
  }
}

/** `GET /studeren/pauzes/:id`. */
export async function studyPause(userId: string, id: string, locale: AppLocale): Promise<AppStudyBreakRequest> {
  const { group } = await pauseInGroupOf(userId, id, locale);
  const pause = await pauseById(id, () => group.name, userId, () => visitorNames([userId]));
  if (!pause) throw new StudyPauseError("NOT_FOUND");
  return pause;
}

/**
 * "Ik kom eraan!" (`coming`) of toch niet, op een vraag om pauze. Wie pauze vroeg, krijgt
 * een melding, één keer per persoon: een tweede tik verandert niets. Die melding volgt geen
 * onderwerp onder Meldingen: wie pauze vroeg, vroeg om een antwoord. Wie zich bedenkt,
 * verdwijnt stil uit de lijst.
 */
export async function replyToPause(
  userId: string,
  id: string,
  coming: boolean,
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyBreakRequest> {
  const { group, fromId, createdAt } = await pauseInGroupOf(userId, id, locale);
  if (fromId === userId) throw new StudyPauseError("OWN_PAUSE");
  if (now.getTime() >= createdAt.getTime() + STUDY_BREAK_OPEN_MS) throw new StudyPauseError("PAUSE_OVER");

  if (!coming) {
    await prisma.studyPauseReply.deleteMany({ where: { nudgeId: id, userId } });
  } else {
    let added = false;
    try {
      await prisma.studyPauseReply.create({ data: { nudgeId: id, userId, createdAt: now } });
      added = true;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2002") throw error;
    }
    if (added) {
      const me = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
      await sendNamedPush([fromId], { id: userId, name: me?.name }, "Iemand uit je groep", (name, receiverLocale) =>
        comingMessage(name, group.name, id, receiverLocale),
      );
    }
  }

  const pause = await pauseById(id, () => group.name, userId, () => visitorNames([userId]));
  if (!pause) throw new StudyPauseError("NOT_FOUND");
  return pause;
}
