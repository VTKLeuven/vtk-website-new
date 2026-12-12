import "server-only";

import { prisma } from "@vtk/db";

import type { AppLocale, AppStudyNudgeErrorCode, AppStudyNudgeKind, AppStudyNudgeResult } from "@/lib/app-api/contract";
import { usersWantingTopic } from "@/lib/app-api/notificationPrefs";
import { sendPushToUsers, type PushMessage } from "@/lib/app-api/push";
import { isLive, openSessionOf } from "@/lib/app-api/study";
import { groupMemberIds } from "@/lib/app-api/studyGroups";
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
 * - een pauze voorstellen: enkel wie zelf bezig is, één per halfuur per groep;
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

export function nudgeMessage(kind: AppStudyNudgeKind, sender: string): PushMessage {
  const path = "/studies?tab=blokken";
  if (kind === "pause") return { title: `${sender} vraagt om pauze te nemen`, body: "Zet je teller op pauze en ga mee.", path };
  if (kind === "cheer") return { title: `${sender} moedigt je aan`, body: "Nog even volhouden.", path };
  return { title: "Zou jij niet moeten studeren? 🤨", body: `Vraagt ${sender} zich af.`, path };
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
  const others = group.members.filter((id) => id !== userId);
  const sender = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  const name = sender?.name.trim().split(/\s+/)[0] || "Iemand uit je groep";
  const day = ymdKey(brusselsYMD(now));

  let receivers: string[];
  let slot: string;
  let toId: string | null = null;
  if (input.kind === "pause") {
    if (!(await isStudying(userId, now))) throw new StudyNudgeError("NOT_STUDYING");
    receivers = others;
    // De praesidiumgroep telt zestig mensen die zich er niet voor opgaven: daar
    // enkel wie nu zelf bezig is.
    if (group.kind === "praesidium") {
      const open = await prisma.studySession.findMany({ where: { userId: { in: others }, endedAt: null } });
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

  try {
    await prisma.studyNudge.create({ data: { fromId: userId, toId, groupId, kind: input.kind, slot } });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw new StudyNudgeError("TOO_SOON");
    throw error;
  }

  const wanting = await usersWantingTopic(receivers, TOPICS[input.kind]);
  const outcome = await sendPushToUsers(wanting, nudgeMessage(input.kind, name));
  return { sent: outcome.sent > 0 ? wanting.length : 0 };
}
