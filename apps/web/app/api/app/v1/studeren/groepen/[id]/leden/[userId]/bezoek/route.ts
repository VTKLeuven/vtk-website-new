import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyNoteSchema } from "@/lib/app-api/schemas";
import { StudyGroupError } from "@/lib/app-api/studyGroups";
import { StudyNoteError, leaveStudyNote } from "@/lib/app-api/studyNotes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Een bloem, een tekening of een briefje achterlaten op het eiland van een groepsgenoot. */
export async function POST(request: Request, context: { params: Promise<{ id: string; userId: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id, userId } = await context.params;
    const input = appStudyNoteSchema.parse(await readAppJson(request));
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await leaveStudyNote(session.user.id, id, userId, input, locale));
  } catch (error) {
    if (error instanceof StudyNoteError) return appError(request, error.code, error.code === "NOT_FOUND" ? 404 : 400);
    if (error instanceof StudyGroupError) return appError(request, error.code, 404);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
