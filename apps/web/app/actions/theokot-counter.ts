"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@vtk/db";
import { signOut } from "@vtk/auth/server";
import { getActualSession, requirePermission } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { normalizeCounterLabel } from "@/lib/theokotCounter";
import { currentCounterDevice, newCounterToken, setCounterCookie } from "@/lib/theokotCounter-server";

/**
 * De balie-pc koppelen en ontkoppelen. Zie `lib/theokotCounter-server.ts` en
 * docs/design-decisions.md, "Afhaalbalie: de balie-pc".
 */

function revalidateCounter() {
  revalidatePath("/[locale]/theokot/balie", "layout");
  revalidatePath("/admin/theokot/instellingen");
  revalidatePath("/en/admin/theokot/instellingen");
}

/**
 * Maakt van de browser waarin dit gebeurt de balie-pc, en logt het account van
 * wie koppelde daar meteen uit: dat is het hele punt, er blijft op de balie-pc
 * geen account achter.
 *
 * Was deze browser al gekoppeld, dan vervalt de oude koppeling. Haar token
 * staat na deze actie nergens meer, dus ze zou anders als een pc die nooit meer
 * komt in de lijst blijven staan.
 */
export async function pairCounterDeviceAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("theokot.manage");
  const label = normalizeCounterLabel(formData.get("label"));
  const previous = await currentCounterDevice();
  const { raw, hash } = newCounterToken();

  const device = await prisma.$transaction(async (tx) => {
    if (previous) {
      await tx.theokotCounterDevice.updateMany({
        where: { id: previous.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return tx.theokotCounterDevice.create({
      data: { label, tokenHash: hash, createdById: session.user.id },
      select: { id: true },
    });
  });

  await setCounterCookie(raw);
  // Voor het uitloggen: de auditlog leest wie er ingelogd is.
  await logAudit({
    action: "create",
    entity: "theokotCounterDevice",
    entityId: device.id,
    target: label,
    summary: previous ? `pc opnieuw gekoppeld als afhaalbalie (was ${previous.label})` : "pc gekoppeld als afhaalbalie",
  });
  await signOut(await headers());

  revalidateCounter();
  // Naar de balie zelf: die toont nu de naam van de pc in de kop en wie er
  // ingelogd is (niemand), en dat is de bevestiging. Buiten elke try/catch.
  redirect(`${formData.get("locale") === "en" ? "/en" : ""}/theokot/balie`);
}

/**
 * Ontkoppelt een balie-pc vanuit de admin. De rij blijft staan met `revokedAt`,
 * zodat wat die pc registreerde haar naam houdt; de cookie op de pc opent vanaf
 * nu niets meer.
 */
export async function revokeCounterDeviceAction(formData: FormData): Promise<SaveState> {
  await requirePermission("theokot.manage");
  const id = String(formData.get("id") ?? "");
  const device = await prisma.theokotCounterDevice.findUnique({ where: { id }, select: { label: true } });
  if (!device) return saveError("NOT_FOUND");

  const { count } = await prisma.theokotCounterDevice.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (count === 0) return saveError("ALREADY_REVOKED");

  await logAudit({
    action: "revoke",
    entity: "theokotCounterDevice",
    entityId: id,
    target: device.label,
    summary: "balie-pc ontkoppeld",
  });
  revalidateCounter();
  return saveOk();
}

/**
 * Uitloggen op de balie-pc zonder van de balie weg te gaan. De gewone knop in
 * het profielmenu stuurt naar de startpagina, en dan moet de volgende shifter
 * de balie eerst terugzoeken. De koppeling van de pc blijft.
 */
export async function signOutAtCounterAction(): Promise<SaveState> {
  // Al uitgelogd (een tweede klik, of de sessie liep af) is ook goed.
  if (await getActualSession()) await signOut(await headers());
  revalidateCounter();
  return saveOk();
}
