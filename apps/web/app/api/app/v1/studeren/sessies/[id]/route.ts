import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudySittingSchema } from "@/lib/app-api/schemas";
import {
  chooseOvertimeBuilding,
  chooseStopwatchBuilding,
  deleteStudySitting,
  editStudySitting,
  setSittingSubject,
  shortenStudySitting,
  StudySittingError,
} from "@/lib/app-api/studySittings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS = {
  NOT_FOUND: 404,
  RUNNING: 409,
  TOO_LONG: 400,
  NOT_STOPWATCH: 400,
  NOT_REACHED: 400,
  OVERLAP: 409,
  BAD_RANGE: 400,
  NO_OVERTIME: 400,
  AWAY: 409,
} as const;

/**
 * Een vorige keer zitten een ander begin en einde geven (`{ startedAt, endedAt }`, sinds 13
 * december 2026; tijd erbij levert geen bakstenen op), inkorten zoals een oudere app dat
 * vraagt (`{ seconds }`), na een stopwatch het gebouw kiezen (`{ building }`), of na een timer
 * of pomodoro van je overuren een tweede gebouw maken (`{ overtime }`), of achteraf een vak
 * geven (`{ subject }`, 16 december 2026).
 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const input = appStudySittingSchema.parse(await readAppJson(request));
    if ("overtime" in input) return appJson(request, await chooseOvertimeBuilding(session.user.id, id, input.overtime));
    if ("subject" in input) return appJson(request, await setSittingSubject(session.user.id, id, input.subject));
    if ("building" in input) return appJson(request, await chooseStopwatchBuilding(session.user.id, id, input.building));
    if ("startedAt" in input) {
      const range = { startedAt: new Date(input.startedAt), endedAt: new Date(input.endedAt) };
      return appJson(request, await editStudySitting(session.user.id, id, range));
    }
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
