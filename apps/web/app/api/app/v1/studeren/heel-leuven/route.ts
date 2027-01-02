import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { studyAllLeuven } from "@/lib/app-api/studyAllLeuven";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Wat iedereen vandaag bouwde, op één eiland. Staat de schakelaar op de site uit, dan bestaat het niet. */
export async function GET(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const city = await studyAllLeuven(session.user.id);
    return city ? appJson(request, city) : appError(request, "NOT_FOUND", 404);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
