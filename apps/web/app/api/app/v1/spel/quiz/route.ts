import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { spelErrorResponse } from "@/lib/spel/overview";
import { getQuiz, startQuiz } from "@/lib/spel/quiz";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** De quiz van vandaag: de stand bij je vrienden, en de vragen als je al begon. */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await getQuiz(session.user.id, locale));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

/** Beginnen. De klok loopt vanaf nu; nog eens beginnen geeft dezelfde quiz terug. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await startQuiz(session.user.id, locale));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, POST, OPTIONS");
}
