import "server-only";

import type { AppFriends, AppLocale } from "@/lib/app-api/contract";
import { StudyGroupError, groupMemberIds } from "@/lib/app-api/studyGroups";
import { friendsPayload, requestFriend } from "@/lib/burgieclan/friends";

/**
 * Een groepsgenoot als vriend vragen, vanuit de ranglijst van Samen blokken. Enkel wie nu
 * met jou in die groep zit; een ander account bestaat hier niet, zodat een id niets verraadt.
 * Vroeg die jou al, dan zijn jullie meteen vrienden (`added`).
 */
export async function askGroupMember(
  userId: string,
  groupId: string,
  targetId: string,
  locale: AppLocale,
): Promise<AppFriends> {
  const group = await groupMemberIds(userId, groupId, locale);
  if (targetId === userId || !group.members.includes(targetId)) throw new StudyGroupError("NOT_FOUND");
  const added = await requestFriend(userId, targetId);
  return friendsPayload(userId, added ?? undefined);
}
