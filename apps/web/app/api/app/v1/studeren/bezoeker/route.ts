import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyVisitorSchema } from "@/lib/app-api/schemas";
import { StudyVisitorError, findVisitor } from "@/lib/app-api/studyVisitors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `{ key }`: iemand aantikken die vandaag over je eiland wandelt. */
export async function POST(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const { key } = appStudyVisitorSchema.parse(await readAppJson(request));
    return appJson(request, await findVisitor(session.user.id, key));
  } catch (error) {
    if (error instanceof StudyVisitorError) return appError(request, error.code, 409);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
