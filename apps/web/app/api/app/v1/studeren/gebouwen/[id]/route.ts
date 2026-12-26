import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyBuildSchema } from "@/lib/app-api/schemas";
import { demolishStudyBuild, replaceStudyBuild, swapStudyBuilds } from "@/lib/app-api/studyPlots";
import { StudySittingError } from "@/lib/app-api/studySittings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

function failed(request: Request, error: unknown): Response {
  if (error instanceof StudySittingError) return appError(request, error.code, error.code === "NOT_FOUND" ? 404 : 400);
  return appErrorResponse(request, error);
}

/** Een gebouw van plaats wisselen (`{ swapWith }`) of een ander laten worden (`{ building }`). */
export async function PATCH(request: Request, context: Context) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const input = appStudyBuildSchema.parse(await readAppJson(request));
    if ("swapWith" in input) return appJson(request, await swapStudyBuilds(session.user.id, id, input.swapWith));
    return appJson(request, await replaceStudyBuild(session.user.id, id, input.building));
  } catch (error) {
    return failed(request, error);
  }
}

/** Een gebouw dat af is, afbreken. */
export async function DELETE(request: Request, context: Context) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    return appJson(request, await demolishStudyBuild(session.user.id, id));
  } catch (error) {
    return failed(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "PATCH, DELETE, OPTIONS");
}
