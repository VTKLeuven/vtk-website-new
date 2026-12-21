import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import type { AppFriendSearch } from "@/lib/app-api/contract";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { searchFriendCandidates } from "@/lib/burgieclan/friends";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Leden zoeken op naam, om een vriendschapsverzoek te sturen. Minder dan drie letters geeft niets. */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 100);
    const payload: AppFriendSearch = { results: await searchFriendCandidates(session.user.id, query) };
    return appJson(request, payload);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
