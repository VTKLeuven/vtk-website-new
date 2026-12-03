import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appQuizAnswerSchema } from "@/lib/app-api/schemas";
import { spelErrorResponse } from "@/lib/spel/overview";
import { answerQuiz } from "@/lib/spel/quiz";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Eén antwoord. De server zegt pas nu wat juist was, en een antwoord geef je maar één keer. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    const input = appQuizAnswerSchema.parse(await readAppJson(request));
    return appJson(request, await answerQuiz(session.user.id, locale, input));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
