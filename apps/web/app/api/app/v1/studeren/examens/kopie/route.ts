import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyExamCopySchema } from "@/lib/app-api/schemas";
import { mirrorExams } from "@/lib/app-api/studyExams";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Je eigen examens uit de blokkalender van Burgieclan, voor de kopie op vtk.be. */
export async function PUT(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const { exams } = appStudyExamCopySchema.parse(await readAppJson(request));
    await mirrorExams(session.user.id, exams);
    return appJson(request, { count: exams.length });
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "PUT, OPTIONS");
}
