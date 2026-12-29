import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyWallSchema } from "@/lib/app-api/schemas";
import { StudyGroupError } from "@/lib/app-api/studyGroups";
import { StudyWallError, drawOnStudyWall, studyWall } from "@/lib/app-api/studyWall";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function wallErrorResponse(request: Request, error: unknown) {
  if (error instanceof StudyWallError) return appError(request, error.code, error.code === "NOT_FOUND" ? 404 : 400);
  if (error instanceof StudyGroupError) return appError(request, error.code, 404);
  return appErrorResponse(request, error);
}

const localeOf = (request: Request) => appLocaleFrom(new URL(request.url).searchParams.get("locale"));

/** De muur van een groep, met hoeveel pixels je nog mag zetten. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    return appJson(request, await studyWall(session.user.id, id, localeOf(request)));
  } catch (error) {
    return wallErrorResponse(request, error);
  }
}

/** Pixels zetten; het antwoord is de muur zoals ze dan is, ook met wat anderen intussen deden. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const { pixels } = appStudyWallSchema.parse(await readAppJson(request));
    return appJson(request, await drawOnStudyWall(session.user.id, id, pixels, localeOf(request)));
  } catch (error) {
    return wallErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, POST, OPTIONS");
}
