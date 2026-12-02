import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import type { AppFriends } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appFriendAddSchema } from "@/lib/app-api/schemas";
import { addFriend, FriendCodeError, listFriends } from "@/lib/burgieclan/friends";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Wiens lessenrooster je ziet, en wie het jouwe ziet: dat is altijd dezelfde lijst. */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const payload: AppFriends = { friends: await listFriends(session.user.id) };
    return appJson(request, payload);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

/** De code van een vriend gescand. De app vertaalt de foutcode (`AppFriendError`). */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const { code } = appFriendAddSchema.parse(await readAppJson(request));
    const added = await addFriend(session.user.id, code);
    const payload: AppFriends = { friends: await listFriends(session.user.id), added };
    return appJson(request, payload);
  } catch (error) {
    if (error instanceof FriendCodeError) return appError(request, error.code, 400);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, POST, OPTIONS");
}
