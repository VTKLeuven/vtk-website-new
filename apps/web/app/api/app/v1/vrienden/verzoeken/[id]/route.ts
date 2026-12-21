import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appFriendAnswerSchema } from "@/lib/app-api/schemas";
import {
  answerFriendRequest,
  FriendCodeError,
  friendsPayload,
  withdrawFriendRequest,
} from "@/lib/burgieclan/friends";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const codeError = (request: Request, error: FriendCodeError) =>
  appError(request, error.code, error.code === "REQUEST_NOT_FOUND" ? 404 : 400);

/** Een verzoek aan jou aanvaarden (`{ accept: true }`) of weigeren. */
export async function POST(request: Request, context: Context) {
  try {
    const session = await requireSession();
    const { accept } = appFriendAnswerSchema.parse(await readAppJson(request));
    const added = await answerFriendRequest(session.user.id, (await context.params).id, accept);
    return appJson(request, await friendsPayload(session.user.id, added ?? undefined));
  } catch (error) {
    if (error instanceof FriendCodeError) return codeError(request, error);
    return appErrorResponse(request, error);
  }
}

/** Je eigen verzoek intrekken. */
export async function DELETE(request: Request, context: Context) {
  try {
    const session = await requireSession();
    await withdrawFriendRequest(session.user.id, (await context.params).id);
    return appJson(request, await friendsPayload(session.user.id));
  } catch (error) {
    if (error instanceof FriendCodeError) return codeError(request, error);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, DELETE, OPTIONS");
}
