import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyShopSchema } from "@/lib/app-api/schemas";
import { StudyShopError, buyStudyItem, studyShop, chooseStudyTheme, wearStudyAvatar } from "@/lib/app-api/studyCity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Je saldo, wat je al hebt, en welke avatar en welk thema aan staan. */
export async function GET(request: Request) {
  try {
    const session = await requireStudyMember(request);
    return appJson(request, await studyShop(session.user.id));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

/** `{ buy: "avatar:raket" }` kopen, `{ avatar }` aandoen (`null` = je foto), `{ theme }` kiezen. */
export async function POST(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const input = appStudyShopSchema.parse(await readAppJson(request));
    if ("buy" in input) await buyStudyItem(session.user.id, input.buy);
    else if ("avatar" in input) await wearStudyAvatar(session.user.id, input.avatar);
    else await chooseStudyTheme(session.user.id, input.theme);
    return appJson(request, await studyShop(session.user.id));
  } catch (error) {
    if (error instanceof StudyShopError) return appError(request, error.code, 400);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, POST, OPTIONS");
}
