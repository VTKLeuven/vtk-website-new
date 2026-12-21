import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import type { AppAlmadleFinish } from "@/lib/app-api/contract";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { finishAlmadle, getAlmadle } from "@/lib/spel/almadle";
import { SpelError } from "@/lib/spel/friends";
import { spelErrorResponse } from "@/lib/spel/overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** De ranglijst van Almadle van vandaag (of `?date=`) bij jou en je vrienden. */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const date = new URL(request.url).searchParams.get("date");
    return appJson(request, await getAlmadle(session.user.id, date));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

/** Het einde van je spel van die dag: hoeveel beurten en of je het raadde. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = (await request.json().catch(() => null)) as Partial<AppAlmadleFinish> | null;
    if (!body || typeof body.date !== "string" || typeof body.guesses !== "number" || typeof body.won !== "boolean") {
      throw new SpelError("ALMADLE_CLOSED");
    }
    return appJson(request, await finishAlmadle(session.user.id, { date: body.date, guesses: body.guesses, won: body.won }));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, POST, OPTIONS");
}
