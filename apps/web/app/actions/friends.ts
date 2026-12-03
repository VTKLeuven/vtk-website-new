"use server";

import { redirect } from "next/navigation";

import { FriendCodeError, addFriend } from "@/lib/burgieclan/friends";
import { requireSession } from "@/lib/session";

/** Een vriendenlink bevestigen op de site, voor wie de app niet bij de hand heeft. */
export async function acceptFriendLinkAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const code = String(formData.get("code") ?? "");
  const base = formData.get("locale") === "en" ? "/en" : "";
  try {
    await addFriend(session.user.id, code);
  } catch (error) {
    // De pagina zegt zelf wat er met de link is.
    if (!(error instanceof FriendCodeError)) throw error;
  }
  redirect(`${base}/vriend/${encodeURIComponent(code)}`);
}
