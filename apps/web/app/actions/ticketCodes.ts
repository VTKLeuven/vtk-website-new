"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/session";
import { accountingCodesFit } from "@/lib/accounting/server";
import { logAudit } from "@/lib/audit";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { parseApprovalItems } from "@/lib/inkomsten/ticketCodes";
import { approveTicketCode, approveTicketCodes, withdrawTicketCodeApproval } from "@/lib/inkomsten/ticketCodesServer";

/**
 * Beheer keurt de boekhoudcode van een ticketverkoop goed, of verbetert ze, in
 * /admin/inkomsten/ticketverkopen (Dopl WEBSITE-96). Achter `income.manage`,
 * zoals de rest van de online inkomsten: Beheer hoeft geen rechten op de
 * verkoop zelf te hebben. Zie docs/inkomsten.md, "Ticketverkopen".
 */

/** Foutcodes die enkel dit tabblad kent; de rest komt uit `incomeErrorMessages`. */
export type TicketCodeErrorCode = "CODE_CHANGED";

function revalidate(eventIds: string[]): void {
  revalidatePath("/[locale]/admin/inkomsten", "layout");
  // De instellingen van de verkoop tonen of Beheer de code goedkeurde.
  for (const prefix of ["", "/en"]) {
    for (const id of eventIds) {
      revalidatePath(`${prefix}/admin/tickets/${id}`);
      revalidatePath(`${prefix}/admin/tickets/${id}/instellingen`);
    }
  }
}

function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim().slice(0, 64);
}

/** De taal van de pagina, voor de melding; het formulier stuurt ze mee. */
function isEnglish(formData: FormData): boolean {
  return field(formData, "locale") === "en";
}

/** "1 bestelling", "3 bestellingen". */
function orders(count: number, en: boolean): string {
  if (en) return `${count} ${count === 1 ? "order" : "orders"}`;
  return `${count} ${count === 1 ? "bestelling" : "bestellingen"}`;
}

/** "1 ticketverkoop", "3 ticketverkopen". */
function sales(count: number, en: boolean): string {
  if (en) return `${count} ticket ${count === 1 ? "sale" : "sales"}`;
  return `${count} ${count === 1 ? "ticketverkoop" : "ticketverkopen"}`;
}

/**
 * Eén verkoop goedkeuren, met de code die er staat of met een andere. De code
 * die de pagina toonde, reist mee (`expectedCodeId`): koos de post intussen een
 * andere, dan verandert er niets.
 */
export async function approveTicketCodeAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("income.manage");
  const en = isEnglish(formData);
  const eventId = field(formData, "eventId");
  const codeId = field(formData, "accountingCodeId");
  const expectedCodeId = field(formData, "expectedCodeId") || null;
  if (!eventId) return saveError("NOT_FOUND");
  if (!codeId) return saveError("CODE_REQUIRED");
  if (!(await accountingCodesFit([codeId], "revenue"))) return saveError("REVENUE_CODE_REQUIRED");

  const result = await approveTicketCode({ eventId, expectedCodeId, codeId, userId: session.user.id });
  if (!result.ok) return saveError(result.error);

  const label = `${result.code.code} ${result.code.name}`;
  // Een dubbele klik of een tweede tabblad: niets veranderd, en geen fout.
  if (result.already) return saveOk(en ? `Already approved: ${label}.` : `Stond al goedgekeurd: ${label}.`);
  await logAudit({
    action: "update",
    entity: "ticketEvent",
    entityId: eventId,
    target: result.title,
    summary: result.replaced
      ? `boekhoudcode ${result.replaced.code} -> ${result.code.code}, goedgekeurd door Beheer`
      : expectedCodeId
        ? `boekhoudcode ${result.code.code} goedgekeurd door Beheer`
        : `boekhoudcode ${result.code.code} gezet en goedgekeurd door Beheer`,
  });
  revalidate([eventId]);

  if (!result.replaced && expectedCodeId) return saveOk(en ? `Approved: ${label}.` : `Goedgekeurd: ${label}.`);
  // Ook wat nog op betaling wacht, houdt zijn code.
  const kept =
    result.otherOrders > 0
      ? en
        ? ` The ${orders(result.otherOrders, en)} from before keep their code.`
        : ` De ${orders(result.otherOrders, en)} van voordien houden hun code.`
      : "";
  return saveOk(
    en
      ? `Code changed to ${label} and approved; it applies to orders from now on.${kept}`
      : `Code gewijzigd naar ${label} en goedgekeurd; ze geldt voor bestellingen vanaf nu.${kept}`,
  );
}

/** De aangevinkte verkopen goedkeuren, elk met de code die de pagina toonde. */
export async function approveTicketCodesAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("income.manage");
  const en = isEnglish(formData);
  const items = parseApprovalItems(formData.getAll("item"));
  if (items.length === 0) return saveError("NOTHING_SELECTED");
  if (!(await accountingCodesFit(items.map((item) => item.codeId), "revenue"))) return saveError("REVENUE_CODE_REQUIRED");

  const { approved, already, changed } = await approveTicketCodes(items, session.user.id);
  // Enkel een code die veranderde, is iets om na te kijken. Stond alles al
  // goedgekeurd (een tweede tabblad, een dubbele klik), dan is er niets mis.
  if (approved.length === 0 && changed > 0) return saveError("CODE_CHANGED");
  const alreadyNote =
    already > 0
      ? en
        ? `${sales(already, en)} ${already === 1 ? "was" : "were"} already approved.`
        : `${sales(already, en)} ${already === 1 ? "stond" : "stonden"} al goedgekeurd.`
      : "";
  if (approved.length === 0) return saveOk(alreadyNote);
  await logAudit({
    action: "update",
    entity: "ticketEvent",
    entityId: approved.length === 1 ? approved[0].id : null,
    target: approved.length === 1 ? approved[0].title : `${approved.length} ticketverkopen`,
    summary: `boekhoudcode goedgekeurd door Beheer: ${approved.map((event) => `${event.title} (${event.code})`).join(", ")}`.slice(0, 1000),
  });
  revalidate(approved.map((event) => event.id));

  const done = en ? `${sales(approved.length, en)} approved.` : `${sales(approved.length, en)} goedgekeurd.`;
  const changedNote =
    changed > 0
      ? en
        ? `${changed} not: their code changed since the page loaded. Refresh the page to see them.`
        : `${changed} niet: hun code veranderde sinds de pagina laadde. Ververs de pagina om ze te zien.`
      : "";
  return saveOk([done, alreadyNote, changedNote].filter(Boolean).join(" "));
}

/** Een goedkeuring terugdraaien: de verkoop staat weer bij "Na te kijken", de code blijft. */
export async function withdrawTicketCodeApprovalAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("income.manage");
  const en = isEnglish(formData);
  const eventId = field(formData, "eventId");
  if (!eventId) return saveError("NOT_FOUND");
  const result = await withdrawTicketCodeApproval(eventId, session.user.id);
  if (!result.ok) return saveError(result.error);
  // Een dubbele klik: er was niets meer goedgekeurd, dus ook niets te loggen.
  if (result.already) return saveOk(en ? "It was already back under To review." : "Stond al bij Na te kijken.");
  await logAudit({
    action: "update",
    entity: "ticketEvent",
    entityId: eventId,
    target: result.title,
    summary: "goedkeuring van de boekhoudcode ingetrokken door Beheer",
  });
  revalidate([eventId]);
  return saveOk(en ? "Back under To review." : "Terug bij Na te kijken.");
}
