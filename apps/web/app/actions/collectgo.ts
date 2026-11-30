"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";
import { pick } from "@vtk/i18n";
import { logAudit } from "@/lib/audit";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { canTouchOrder, requireCollectGoAccess, type CollectGoAccess } from "@/lib/collectgo/access";
import { getCollectGoConfig, saveCollectGoConfig } from "@/lib/collectgo/connection";
import { normalizeOrderNumber } from "@/lib/collectgo/receipts";
import { browserSessionFromText } from "@/lib/collectgo/browserSession";
import { adoptBrowserSession, forgetCollectGoSession, submitCollectGoCode, syncCollectGoNow, type ManualResult } from "@/lib/collectgo/sync";
import { xtraRoute } from "@/lib/collectgo/transport";

const PATHS = ["/admin/collectgo", "/en/admin/collectgo"];

function revalidateCollectGo() {
  for (const path of PATHS) revalidatePath(path, "layout");
}

function text(formData: FormData, name: string, max = 200): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

type OrderInput = { orderNumber: string; groupId: string; postLabel: string; calendarEventId: string | null; description: string | null };

/**
 * Wat een bestelling zegt, gelezen en getoetst. Een bestelling hangt altijd aan
 * een groep (wie betaalt), en daarnaast aan een evenement of een omschrijving:
 * zonder een van beide weet Beheer niet waarvoor het was.
 */
async function readOrder(formData: FormData, access: CollectGoAccess): Promise<OrderInput | SaveState> {
  const orderNumber = normalizeOrderNumber(text(formData, "orderNumber", 40));
  if (!orderNumber) return saveError("INVALID_ORDER_NUMBER");
  const groupId = text(formData, "groupId", 60);
  if (!groupId) return saveError("MISSING_GROUP");
  if (!access.canManage && !access.groupIds.includes(groupId)) return saveError("NOT_YOUR_GROUP");
  const group = await prisma.group.findUnique({ where: { id: groupId }, select: { nameNl: true, nameEn: true } });
  if (!group) return saveError("MISSING_GROUP");
  const calendarEventId = text(formData, "calendarEventId", 60) || null;
  if (calendarEventId && !(await prisma.calendarEvent.findUnique({ where: { id: calendarEventId }, select: { id: true } }))) {
    return saveError("MISSING_EVENT");
  }
  const description = text(formData, "description", 300) || null;
  if (!calendarEventId && !description) return saveError("MISSING_PURPOSE");
  return { orderNumber, groupId, postLabel: pick(group.nameNl, group.nameEn, "nl"), calendarEventId, description };
}

async function duplicateDetail(orderNumber: string): Promise<string | undefined> {
  const existing = await prisma.collectGoOrder.findUnique({ where: { orderNumber }, select: { postLabel: true } });
  return existing ? `Ordernummer ${orderNumber} staat al op ${existing.postLabel}.` : undefined;
}

/** Een bestelling melden of wijzigen (tabblad Bestellingen, en de koppeling vanuit een kasticket). */
export async function saveCollectGoOrderAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const access = await requireCollectGoAccess("order");
  const id = text(formData, "id", 60);
  const input = await readOrder(formData, access);
  if ("status" in input) return input;

  if (id) {
    const existing = await prisma.collectGoOrder.findUnique({ where: { id } });
    if (!existing) return saveError("NOT_FOUND");
    if (!canTouchOrder(access, existing)) return saveError("NOT_YOUR_GROUP");
    if (existing.orderNumber !== input.orderNumber) {
      const duplicate = await duplicateDetail(input.orderNumber);
      if (duplicate) return saveError("DUPLICATE_ORDER", duplicate);
    }
    try {
      await prisma.collectGoOrder.update({ where: { id }, data: input });
    } catch (error) {
      if (isUniqueViolation(error)) return saveError("DUPLICATE_ORDER", await duplicateDetail(input.orderNumber));
      throw error;
    }
    await logAudit({ action: "update", entity: "collectGoOrder", entityId: id, target: input.orderNumber, summary: input.postLabel });
    revalidateCollectGo();
    const back = text(formData, "returnTo", 200);
    // Na het bewerken terug naar de lijst: het formulier stond op `?bewerk=`,
    // en dat scherm hoort niet open te blijven.
    if (back.startsWith("/admin/collectgo") || back.startsWith("/en/admin/collectgo")) redirect(back);
    return saveOk();
  }

  // Eerst kijken, zodat een gewone dubbele melding geen fout in de logs zet; de
  // vangst hieronder blijft voor twee meldingen op hetzelfde moment.
  const duplicate = await duplicateDetail(input.orderNumber);
  if (duplicate) return saveError("DUPLICATE_ORDER", duplicate);
  let created;
  try {
    created = await prisma.collectGoOrder.create({ data: { ...input, createdById: access.session.user.id } });
  } catch (error) {
    if (isUniqueViolation(error)) return saveError("DUPLICATE_ORDER", await duplicateDetail(input.orderNumber));
    throw error;
  }
  await logAudit({ action: "create", entity: "collectGoOrder", entityId: created.id, target: input.orderNumber, summary: input.postLabel });
  revalidateCollectGo();
  const receipt = await prisma.collectGoReceipt.findFirst({ where: { orderNumber: input.orderNumber }, select: { id: true } });
  return saveOk(
    receipt
      ? `Bestelling ${input.orderNumber} gemeld; het kasticket is er al en hangt nu aan ${input.postLabel}.`
      : `Bestelling ${input.orderNumber} gemeld. Het kasticket komt vanzelf binnen zodra Collect&Go het maakt.`,
  );
}

/** Een bestelling schrappen; het kasticket zelf blijft, maar hangt dan aan niemand meer. */
export async function deleteCollectGoOrderAction(formData: FormData): Promise<SaveState> {
  const access = await requireCollectGoAccess("order");
  const id = text(formData, "id", 60);
  const order = await prisma.collectGoOrder.findUnique({ where: { id } });
  if (!order) return saveError("NOT_FOUND");
  if (!canTouchOrder(access, order)) return saveError("NOT_YOUR_GROUP");
  await prisma.collectGoOrder.delete({ where: { id } });
  await logAudit({ action: "delete", entity: "collectGoOrder", entityId: id, target: order.orderNumber, summary: order.postLabel });
  revalidateCollectGo();
  return saveOk();
}

/**
 * Het ordernummer van een kasticket met de hand zetten of verbeteren (Beheer):
 * voor een PDF die niet te lezen was, of een kasticket zonder ordernummer.
 * Leeg maakt het weer leeg. Een volgende ronde overschrijft dit niet.
 */
export async function setReceiptOrderNumberAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireCollectGoAccess("manage");
  const id = text(formData, "id", 60);
  const raw = text(formData, "orderNumber", 40);
  const orderNumber = raw ? normalizeOrderNumber(raw) : null;
  if (raw && !orderNumber) return saveError("INVALID_ORDER_NUMBER");
  const receipt = await prisma.collectGoReceipt.findUnique({ where: { id }, select: { orderNumber: true, ticketNumber: true, xtraId: true } });
  if (!receipt) return saveError("NOT_FOUND");
  await prisma.collectGoReceipt.update({ where: { id }, data: { orderNumber, orderNumberManual: true } });
  await logAudit({
    action: "update",
    entity: "collectGoReceipt",
    entityId: id,
    target: receipt.ticketNumber ? `Kasticket ${receipt.ticketNumber}` : `Kasticket ${receipt.xtraId}`,
    summary: `ordernummer ${receipt.orderNumber ?? "leeg"} → ${orderNumber ?? "leeg"}`,
  });
  revalidateCollectGo();
  return saveOk();
}

// -----------------------------------------------------------------------------
// Verbinding met Xtra
// -----------------------------------------------------------------------------

export async function saveCollectGoConfigAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireCollectGoAccess("manage");
  const email = text(formData, "email", 200).toLowerCase();
  const password = typeof formData.get("password") === "string" ? String(formData.get("password")) : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return saveError("INVALID_EMAIL");
  const codeMailbox = text(formData, "codeMailbox", 200).toLowerCase();
  if (codeMailbox && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(codeMailbox)) return saveError("INVALID_EMAIL");
  await saveCollectGoConfig({ email, password: password.slice(0, 200), codeMailbox });
  await logAudit({
    action: "update",
    entity: "collectGoConnection",
    target: email,
    summary: password ? "account en wachtwoord gewijzigd" : "account gewijzigd",
  });
  revalidateCollectGo();
  return saveOk();
}

function resultState(result: ManualResult): SaveState {
  if ("busy" in result) return saveError("BUSY");
  if (result.status === "WAITING_FOR_CODE") return saveOk("Xtra vraagt een code. Vul ze hieronder in.");
  if (result.error && result.status !== "CONNECTED") return saveError("XTRA_FAILED", result.error);
  const more = result.remaining > 0 ? ` Nog ${result.remaining} op te halen; die volgen bij de volgende ronde.` : "";
  return saveOk(
    result.imported === 0
      ? `Verbonden met Xtra. Geen nieuwe kastickets.${more}`
      : `Verbonden met Xtra. ${result.imported} nieuwe kasticket${result.imported === 1 ? "" : "s"} binnengehaald.${more}`,
  );
}

/** "Aanmelden" of "Nu synchroniseren": met een beheerder erbij, dus ook met het wachtwoord. Een sms nooit. */
export async function syncCollectGoNowAction(_prev: SaveState, _formData: FormData): Promise<SaveState> {
  void _formData;
  await requireCollectGoAccess("manage");
  const result = await syncCollectGoNow();
  if (!("busy" in result)) {
    await logAudit({
      action: "sync",
      entity: "collectGoConnection",
      target: "Xtra",
      summary: result.error ?? `${result.imported} kastickets binnengehaald`,
    });
  }
  revalidateCollectGo();
  return resultState(result);
}

export async function submitCollectGoCodeAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireCollectGoAccess("manage");
  const code = text(formData, "code", 20).replace(/\s/g, "");
  if (!/^\d{4,8}$/.test(code)) return saveError("INVALID_CODE");
  const result = await submitCollectGoCode(code);
  revalidateCollectGo();
  if ("wrongCode" in result) return saveError("WRONG_CODE", result.wrongCode);
  if ("expired" in result) return saveError("CODE_EXPIRED");
  if ("noRoute" in result) return saveError("NO_ROUTE");
  if (!("busy" in result)) {
    await logAudit({ action: "sync", entity: "collectGoConnection", target: "Xtra", summary: result.error ?? "aangemeld met een code" });
  }
  return resultState(result);
}

/**
 * "Sessie overnemen": de cURL-opdrachten of de HAR-export uit de DevTools van
 * een beheerder die in zijn eigen browser bij Xtra aanmeldde. Enkel de cookies van de twee
 * Xtra-hosts worden bewaard (versleuteld); de rest van wat geplakt werd, niet,
 * en ook niet in de auditlog.
 */
export async function adoptCollectGoSessionAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireCollectGoAccess("manage");
  const har = formData.get("har");
  const pasted =
    har instanceof File && har.size > 0
      ? har.size > 40_000_000
        ? ""
        : await har.text()
      : typeof formData.get("curl") === "string"
        ? String(formData.get("curl")).slice(0, 5_000_000)
        : "";
  const config = await getCollectGoConfig();
  // De bevestiging per mail vraagt het mailadres van het account.
  if (!config.email) return saveError("MISSING_EMAIL");
  if (!xtraRoute()) return saveError("NO_ROUTE");
  const session = browserSessionFromText(pasted);
  if (!session.counts["profiel.mijnxtra.be"] && !session.counts["login.myxtra.be"]) return saveError("NO_XTRA_COOKIES");
  const result = await adoptBrowserSession(session.jar);
  await logAudit({
    action: "update",
    entity: "collectGoConnection",
    target: "Xtra",
    summary:
      "sessie overgenomen uit een browser" +
      ("busy" in result ? "" : result.error ? `: ${result.error}` : `, ${result.imported} kastickets binnengehaald`),
  });
  revalidateCollectGo();
  if ("busy" in result) return saveError("BUSY");
  if (result.status === "NEEDS_LOGIN" || result.status === "NOT_CONNECTED") return saveError("SESSION_NOT_ACCEPTED");
  const state = resultState(result);
  if (state.status === "success" && !session.hasLoginSession) {
    return saveOk(
      `${state.detail ?? "Overgenomen."} Let op: de cookies van login.myxtra.be ontbraken, dus binnen een dag moet je dit opnieuw doen. Vink in DevTools "Preserve log" aan vóór je aanmeldt.`,
    );
  }
  return state;
}

export async function forgetCollectGoSessionAction(_formData: FormData): Promise<SaveState> {
  void _formData;
  await requireCollectGoAccess("manage");
  await forgetCollectGoSession();
  await logAudit({ action: "delete", entity: "collectGoConnection", target: "Xtra", summary: "sessie vergeten" });
  revalidateCollectGo();
  return saveOk();
}
