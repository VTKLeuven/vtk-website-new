import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom, type AppStudyExamRecallErrorCode } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyExamRecallSchema } from "@/lib/app-api/schemas";
import { examRecall, sendExamRecall, skipExamRecall, StudyExamRecallError } from "@/lib/app-api/studyExamRecall";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS: Record<AppStudyExamRecallErrorCode, number> = {
  NOT_FOUND: 404,
  EARLY: 409,
  CLOSED: 409,
  NO_COURSE: 409,
  NO_QUESTION: 400,
  TOO_LONG: 400,
  LOCKED: 409,
};

function failed(request: Request, error: unknown): Response {
  if (error instanceof StudyExamRecallError) return appError(request, error.code, STATUS[error.code]);
  return appErrorResponse(request, error);
}

/** "Wat vroegen ze?": een eigen examen, en wat er al van bekend is (`AppStudyExamRecall`). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await params;
    const query = new URL(request.url).searchParams;
    const course = /^[1-9]\d{0,8}$/.exec(query.get("vak") ?? "");
    return appJson(request, await examRecall(session.user.id, id, appLocaleFrom(query.get("locale")), course ? Number(course[0]) : null));
  } catch (error) {
    return failed(request, error);
  }
}

/** `{ questions, courseId? }`: de vragen die je nog weet (`AppStudyExamRecallResult`). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await params;
    const input = appStudyExamRecallSchema.parse(await readAppJson(request));
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await sendExamRecall(session.user.id, id, input, locale));
  } catch (error) {
    return failed(request, error);
  }
}

/** "Ik weet niets meer": de vraag komt niet terug, ook niet als melding. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    await skipExamRecall(session.user.id, (await params).id);
    return appJson(request, { ok: true });
  } catch (error) {
    return failed(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, POST, DELETE, OPTIONS");
}
