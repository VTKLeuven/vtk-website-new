import "server-only";

import type { AppLocale } from "@/lib/app-api/contract";
import type { NamedPerson } from "@/lib/app-api/memberNames";
import { sendPushToUsers, type PushMessage } from "@/lib/app-api/push";
import { visitorNames } from "@/lib/app-api/studyGroups";

/**
 * Een melding waar de naam van een groepsgenoot in staat. Hoe die heet, hangt af van wie ze
 * krijgt (`memberNames.ts`): wie twee keer een Stan kent, leest "Stan P", de rest "Stan". Wie
 * dezelfde naam te zien krijgt, zit samen in één verzending.
 */
export async function sendNamedPush(
  receivers: string[],
  sender: NamedPerson,
  fallback: string,
  message: (name: string, locale: AppLocale) => PushMessage,
): Promise<{ sent: number }> {
  if (receivers.length === 0) return { sent: 0 };
  const names = await visitorNames(receivers);
  const byName = new Map<string, string[]>();
  for (const receiver of receivers) {
    const { name } = names(receiver, sender, fallback);
    byName.set(name, [...(byName.get(name) ?? []), receiver]);
  }
  const outcomes = await Promise.all(
    [...byName].map(([name, userIds]) => sendPushToUsers(userIds, (locale) => message(name, locale))),
  );
  return { sent: outcomes.reduce((total, outcome) => total + outcome.sent, 0) };
}
