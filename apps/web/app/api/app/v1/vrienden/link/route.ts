import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { createFriendLink, friendLink } from "@/lib/burgieclan/friends";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Je vriendenlink, of `{ link: null }` zolang je er geen maakte. */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    return appJson(request, { link: await friendLink(session.user.id) });
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

/** Een nieuwe link maken; de vorige werkt dan niet meer. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    return appJson(request, { link: await createFriendLink(session.user.id) });
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, POST, OPTIONS");
}
