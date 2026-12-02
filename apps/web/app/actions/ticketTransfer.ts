"use server";

import { revalidatePath } from "next/cache";
import { getActualSession } from "@/lib/session";
import { transferTicket } from "@/lib/ticketing/transfer";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";

/**
 * "Overdragen" op de bestelpagina: een ticket naar het account met dit
 * r-nummer. De regels en waarom er geen zoekfunctie is: `lib/ticketing/transfer.ts`.
 */
export async function transferTicketAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  // De echte sessie: een beheerder die de site bekijkt als iemand anders, draagt
  // niets over in diens naam.
  const session = await getActualSession();
  if (!session) return saveError("LOGIN_REQUIRED");
  const ticketId = String(formData.get("ticketId") ?? "");
  const rNumber = String(formData.get("rNumber") ?? "");
  if (!ticketId) return saveError("NOT_YOURS");

  const result = await transferTicket({ ticketId, rawRNumber: rNumber, actorUserId: session.user.id });
  if (!result.ok) return saveError(result.code);

  revalidatePath("/[locale]/tickets/bestelling/[orderId]", "page");
  revalidatePath("/[locale]/account", "page");
  return saveOk();
}
