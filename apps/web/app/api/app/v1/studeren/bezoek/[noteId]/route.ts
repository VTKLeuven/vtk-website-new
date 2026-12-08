import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { StudyNoteError, removeStudyNote } from "@/lib/app-api/studyNotes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Iets weghalen dat een ander op je eiland achterliet. */
export async function DELETE(request: Request, context: { params: Promise<{ noteId: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { noteId } = await context.params;
    await removeStudyNote(session.user.id, noteId);
    return appJson(request, { ok: true });
  } catch (error) {
    if (error instanceof StudyNoteError) return appError(request, error.code, 404);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "DELETE, OPTIONS");
}
