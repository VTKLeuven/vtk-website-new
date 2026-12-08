import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudySittingSchema } from "@/lib/app-api/schemas";
import { chooseStopwatchBuilding, deleteStudySitting, shortenStudySitting, StudySittingError } from "@/lib/app-api/studySittings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS = { NOT_FOUND: 404, RUNNING: 409, TOO_LONG: 400, NOT_STOPWATCH: 400, NOT_REACHED: 400 } as const;

/** Een vorige keer zitten inkorten (`{ seconds }`, nooit langer dan ze was), of na een stopwatch het gebouw kiezen (`{ building }`). */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const input = appStudySittingSchema.parse(await readAppJson(request));
    if ("building" in input) return appJson(request, await chooseStopwatchBuilding(session.user.id, id, input.building));
    return appJson(request, await shortenStudySitting(session.user.id, id, input.seconds));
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
