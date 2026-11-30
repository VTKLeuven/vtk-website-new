import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { prisma } from "@vtk/db";
import { getCurrentSession } from "@/lib/session";
import { logAudit, logSystemAudit, type AuditEntry } from "@/lib/audit";
import { counterDeviceAuditName, type CounterActor } from "@/lib/theokotCounter";

/**
 * De serverkant van de balie-pc: de cookie, het token en wie er aan de balie
 * staat. De regels zelf staan in {@link ./theokotCounter}.
 *
 * Een gekoppelde pc draagt een cookie met 32 willekeurige bytes; de database
 * kent enkel de SHA-256 ervan, zoals bij `UrenloopDeviceToken`. Dat token opent
 * de balie en niets anders: het is geen sessie, er hangt geen account aan, en
 * elke andere pagina ziet de pc als een bezoeker zonder account.
 */

export const COUNTER_DEVICE_COOKIE = "vtk-theokot-balie";

/** 400 dagen: langer laat Chrome een cookie niet leven. Elke balie-actie verlengt hem. */
const COUNTER_DEVICE_MAX_AGE = 400 * 24 * 60 * 60;

/** `lastSeenAt` hoeft niet bij elke scan herschreven te worden. */
const SEEN_EVERY_MS = 60 * 60 * 1000;

function hashCounterToken(raw: string): string {
  return createHash("sha256").update(raw).digest("base64url");
}

export function newCounterToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("base64url");
  return { raw, hash: hashCounterToken(raw) };
}

/** Zet de cookie van de balie-pc. Enkel vanuit een server action. */
export async function setCounterCookie(raw: string): Promise<void> {
  (await cookies()).set(COUNTER_DEVICE_COOKIE, raw, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COUNTER_DEVICE_MAX_AGE,
  });
}

/**
 * De balie-pc waarop deze request binnenkomt, of `null` wanneer deze browser
 * niet (meer) gekoppeld is. Een ingetrokken pc is gewoon niet meer gekoppeld.
 */
export type CounterDevice = {
  id: string;
  label: string;
  /** De SumUp Solo naast deze pc, of `null` zonder kaartlezer. */
  sumupReaderId: string | null;
  sumupReaderName: string | null;
};

export const currentCounterDevice = cache(async (): Promise<CounterDevice | null> => {
  const raw = (await cookies()).get(COUNTER_DEVICE_COOKIE)?.value;
  if (!raw) return null;
  const device = await prisma.theokotCounterDevice.findUnique({
    where: { tokenHash: hashCounterToken(raw) },
    select: {
      id: true,
      label: true,
      revokedAt: true,
      lastSeenAt: true,
      sumupReaderId: true,
      sumupReaderName: true,
    },
  });
  if (!device || device.revokedAt) return null;
  if (!device.lastSeenAt || Date.now() - device.lastSeenAt.getTime() > SEEN_EVERY_MS) {
    // Enkel om in de admin te tonen welke pc nog meedoet; mislukt dat, dan
    // hoort de balie gewoon verder te werken.
    await prisma.theokotCounterDevice
      .update({ where: { id: device.id }, data: { lastSeenAt: new Date() } })
      .catch(() => undefined);
  }
  return {
    id: device.id,
    label: device.label,
    sumupReaderId: device.sumupReaderId,
    sumupReaderName: device.sumupReaderName,
  };
});

/**
 * Wie er aan de balie staat. Een ingelogd account met `theokot.pickup` gaat
 * voor: wie zich op de balie-pc aanmeldt, registreert op zijn eigen naam. Een
 * account zonder dat recht (een shifter die even zijn shiften bekeek) houdt de
 * balie-pc niet tegen.
 */
export const getCounterActor = cache(async (): Promise<CounterActor | null> => {
  const session = await getCurrentSession();
  if (session) {
    const has = (code: string) => session.user.isSuperAdmin || session.permissions.includes(code);
    if (has("theokot.pickup")) {
      return {
        kind: "user",
        userId: session.user.id,
        name: session.user.name,
        manage: has("theokot.manage"),
      };
    }
  }
  const device = await currentCounterDevice();
  return device ? { kind: "device", deviceId: device.id, label: device.label } : null;
});

/**
 * Zoals `requirePermission("theokot.pickup")`, maar de balie-pc mag ook. Gooit
 * dezelfde fouten, zodat de balie-acties zich niet anders gedragen dan voordien.
 */
export async function requireCounterActor(): Promise<CounterActor> {
  const actor = await getCounterActor();
  if (!actor) throw new Error((await getCurrentSession()) ? "FORBIDDEN" : "UNAUTHENTICATED");
  return actor;
}

/**
 * Verlengt de cookie van de balie-pc, zodat een balie die elke week gebruikt
 * wordt nooit ontkoppeld raakt omdat de cookie afliep. Enkel in de acties die
 * iets registreren: een cookie zetten laat Next de pagina opnieuw renderen, en
 * dat hoort niet bij elke toetsaanslag van de suggesties.
 */
export async function extendCounterCookie(actor: CounterActor): Promise<void> {
  if (actor.kind !== "device") return;
  const raw = (await cookies()).get(COUNTER_DEVICE_COOKIE)?.value;
  if (raw) await setCounterCookie(raw);
}

/** Een auditregel op naam van wie er aan de balie staat. */
export async function logCounterAudit(actor: CounterActor, entry: AuditEntry): Promise<void> {
  if (actor.kind === "user") return logAudit(entry);
  return logSystemAudit(entry, counterDeviceAuditName(actor.label));
}
