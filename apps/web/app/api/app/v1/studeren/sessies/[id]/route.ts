import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudySittingSchema } from "@/lib/app-api/schemas";
import { deleteStudySitting, shortenStudySitting, StudySittingError } from "@/lib/app-api/studySittings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS = { NOT_FOUND: 404, RUNNING: 409, TOO_LONG: 400 } as const;

/** Een vorige keer zitten inkorten: `{ seconds }`, nooit langer dan ze was. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const { seconds } = appStudySittingSchema.parse(await readAppJson(request));
    return appJson(request, await shortenStudySitting(session.user.id, id, seconds));
  } catch (error) {
    if (error instanceof StudySittingError) return appError(request, error.code, STATUS[error.code]);
    return appErrorResponse(request, error);
  }
}

/** Een vorige keer zitten weggooien, met wat ze opleverde. */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    return appJson(request, await deleteStudySitting(session.user.id, id));
  } catch (error) {
    if (error instanceof StudySittingError) return appError(request, error.code, STATUS[error.code]);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "PATCH, DELETE, OPTIONS");
}
