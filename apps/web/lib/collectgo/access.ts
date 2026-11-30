import "server-only";

import type { SessionPayload } from "@vtk/auth";
import { prisma } from "@vtk/db";
import { pick } from "@vtk/i18n";
import { getCurrentSession, requireSession } from "@/lib/session";

/**
 * Wie wat mag bij Collect&Go.
 *
 * - Een bestelling melden (het ordernummer bij een post zetten) mag elk lid
 *   van een post, werkgroep of jaarwerking, voor zijn eigen groepen; daar is
 *   geen recht voor nodig, net als bij de afwas van Theokot. Wie bestelt, is
 *   wie het nummer kent.
 * - Alle kastickets zien, koppelen en de verbinding met Xtra beheren vraagt
 *   `collectgo.manage` (Beheer).
 *
 * De zijbalk volgt dezelfde regel (`collectGo` in `lib/admin-nav-visible.ts`).
 */
export type CollectGoAccess = {
  session: SessionPayload;
  canManage: boolean;
  canOrder: boolean;
  groupIds: string[];
};

export function collectGoAccess(session: SessionPayload): CollectGoAccess {
  const canManage = session.user.isSuperAdmin || session.permissions.includes("collectgo.manage");
  const groupIds = session.groups.map((group) => group.id);
  return { session, canManage, canOrder: canManage || groupIds.length > 0, groupIds };
}

/** Voor pagina's: aanmelden is verplicht, het scherm zegt zelf "geen toegang". */
export async function collectGoPageAccess(redirectTo: string): Promise<CollectGoAccess> {
  return collectGoAccess(await requireSession(redirectTo));
}

/** Voor server actions en routes: gooit `UNAUTHENTICATED` of `FORBIDDEN`. */
export async function requireCollectGoAccess(need: "order" | "manage"): Promise<CollectGoAccess> {
  const session = await getCurrentSession();
  if (!session) throw new Error("UNAUTHENTICATED");
  const access = collectGoAccess(session);
  if (need === "manage" ? !access.canManage : !access.canOrder) throw new Error("FORBIDDEN");
  return access;
}

/** Mag deze persoon een bestelling van deze groep zien of wijzigen? */
export function canTouchOrder(access: CollectGoAccess, order: { groupId: string | null; createdById: string | null }): boolean {
  if (access.canManage) return true;
  if (order.createdById === access.session.user.id) return true;
  return order.groupId !== null && access.groupIds.includes(order.groupId);
}

export type GroupChoice = { id: string; name: string; own: boolean };

/**
 * De groepen waarop iemand een bestelling kan zetten: de eigen groepen, en voor
 * Beheer daarna elke actieve groep (die koppelt ook wat een post vergat te
 * melden). `currentGroupId` houdt een gedeactiveerde groep kiesbaar op een
 * bestelling waar ze al op stond.
 */
export async function groupChoices(access: CollectGoAccess, locale: "nl" | "en", currentGroupId?: string | null): Promise<GroupChoice[]> {
  const groups = await prisma.group.findMany({
    where: {
      OR: [
        { id: { in: access.groupIds } },
        ...(access.canManage ? [{ active: true }] : []),
        ...(currentGroupId ? [{ id: currentGroupId }] : []),
      ],
    },
    orderBy: [{ type: "asc" }, { orderInPraesidium: "asc" }, { nameNl: "asc" }],
    select: { id: true, nameNl: true, nameEn: true },
  });
  const choices = groups.map((group) => ({
    id: group.id,
    name: pick(group.nameNl, group.nameEn, locale),
    own: access.groupIds.includes(group.id),
  }));
  return [...choices.filter((choice) => choice.own), ...choices.filter((choice) => !choice.own)];
}

export type EventChoice = { id: string; title: string; date: string };

/**
 * Evenementen om een bestelling aan te hangen: van drie maanden terug tot twee
 * maanden vooruit. Je bestelt voor iets dat eraan komt, en Beheer koppelt soms
 * achteraf; verder terug zoekt niemand.
 */
export async function eventChoices(locale: "nl" | "en", currentEventId?: string | null): Promise<EventChoice[]> {
  const now = Date.now();
  const events = await prisma.calendarEvent.findMany({
    where: {
      OR: [
        { start: { gte: new Date(now - 92 * 86_400_000), lte: new Date(now + 62 * 86_400_000) } },
        ...(currentEventId ? [{ id: currentEventId }] : []),
      ],
    },
    orderBy: { start: "desc" },
    select: { id: true, titleNl: true, titleEn: true, start: true },
    take: 400,
  });
  const format = new Intl.DateTimeFormat(locale === "nl" ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return events.map((event) => ({ id: event.id, title: pick(event.titleNl, event.titleEn, locale), date: format.format(event.start) }));
}
