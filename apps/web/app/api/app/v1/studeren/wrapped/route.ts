import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appErrorResponse, appJson, appNotFound } from "@/lib/app-api/respond";
import { studyWrapped } from "@/lib/app-api/studyWrapped";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Je Blok Wrapped (`AppStudyWrapped`), enkel voor jou. 404 zolang ze er niet is of niet meer. */
export async function GET(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const wrapped = await studyWrapped(session.user.id);
    return wrapped ? appJson(request, wrapped) : appNotFound(request);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
