import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appSpelEveryoneSchema } from "@/lib/app-api/schemas";
import { everyoneBoard, setEveryoneHidden } from "@/lib/spel/everyone";
import { spelErrorResponse } from "@/lib/spel/overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Het algemene klassement van een spel, de quiz of Almadle: `?bord=`. */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const board = new URL(request.url).searchParams.get("bord") ?? "";
    return appJson(request, await everyoneBoard(session.user.id, board));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

/** Of je in het algemene klassement staat; standaard wel. */
export async function PUT(request: Request) {
  try {
    const session = await requireSession();
    const { hidden } = appSpelEveryoneSchema.parse(await readAppJson(request));
    return appJson(request, await setEveryoneHidden(session.user.id, hidden));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, PUT, OPTIONS");
}
