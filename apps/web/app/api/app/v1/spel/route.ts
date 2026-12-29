import { corsPreflight } from "@/lib/cors";
import { getCurrentMember } from "@/lib/session";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { appFeaturedGame } from "@/lib/spel/featuredSetting";
import { spelOverview } from "@/lib/spel/overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Het weetje van vandaag en het uitgelichte spel voor iedereen; met een login ook de quiz, je scores en je uitdagingen. */
export async function GET(request: Request) {
  try {
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    const session = await getCurrentMember();
    const [spel, featured] = await Promise.all([
      spelOverview(session?.user.id ?? null, locale),
      appFeaturedGame(request, locale),
    ]);
    return appJson(request, { ...spel, featured });
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
