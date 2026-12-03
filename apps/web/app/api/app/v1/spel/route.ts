import { corsPreflight } from "@/lib/cors";
import { getCurrentSession } from "@/lib/session";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { spelOverview } from "@/lib/spel/overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Het weetje van vandaag voor iedereen; met een login ook de quiz, je scores en je uitdagingen. */
export async function GET(request: Request) {
  try {
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    const session = await getCurrentSession();
    return appJson(request, await spelOverview(session?.user.id ?? null, locale));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
