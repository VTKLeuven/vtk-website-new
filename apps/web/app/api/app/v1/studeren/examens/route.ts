import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyExamShareSchema } from "@/lib/app-api/schemas";
import { examsSoon, setShareExams } from "@/lib/app-api/studyExams";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Examens van je groepsgenoten vandaag en morgen, en wie jou succes wenste (`AppStudyExamsSoon`). */
export async function GET(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await examsSoon(request, session.user.id, locale));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

/** `{ share }`: of je groepen je examens zien. Geeft daarna hetzelfde als `GET`. */
export async function PUT(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const { share } = appStudyExamShareSchema.parse(await readAppJson(request));
    await setShareExams(session.user.id, share);
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await examsSoon(request, session.user.id, locale));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, PUT, OPTIONS");
}
