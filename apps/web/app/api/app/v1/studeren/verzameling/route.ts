import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { studyCollection } from "@/lib/app-api/studyCity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Welke gebouwen je al afwerkte, en hoever je staat met de prestaties. */
export async function GET(request: Request) {
  try {
    const session = await requireStudyMember(request);
    return appJson(request, await studyCollection(session.user.id));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
