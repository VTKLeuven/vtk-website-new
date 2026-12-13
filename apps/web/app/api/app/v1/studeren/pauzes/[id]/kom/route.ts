import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { StudyPauseError, replyToPause } from "@/lib/app-api/studyNudges";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function reply(request: Request, context: { params: Promise<{ id: string }> }, coming: boolean) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await replyToPause(session.user.id, id, coming, locale));
  } catch (error) {
    if (error instanceof StudyPauseError) return appError(request, error.code, error.code === "NOT_FOUND" ? 404 : 400);
    return appErrorResponse(request, error);
  }
}

/** "Ik kom eraan!": wie pauze vroeg, krijgt een melding. */
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return reply(request, context, true);
}

/** Toch niet: stil uit de lijst. */
export function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  return reply(request, context, false);
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, DELETE, OPTIONS");
}
