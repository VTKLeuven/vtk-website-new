import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { clearStudyRuin } from "@/lib/app-api/studyRuins";
import { StudyShopError } from "@/lib/app-api/studyShopError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Zelf een ruïne van je eiland ruimen. `?prijs=` is wat de app toonde (`AppStudyRuin.self.price`). */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const price = new URL(request.url).searchParams.get("prijs");
    return appJson(request, await clearStudyRuin(session.user.id, id, new Date(), price === null ? undefined : Number(price)));
  } catch (error) {
    if (error instanceof StudyShopError) return appError(request, error.code, error.code === "NOT_A_RUIN" ? 404 : 400);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "DELETE, OPTIONS");
}
