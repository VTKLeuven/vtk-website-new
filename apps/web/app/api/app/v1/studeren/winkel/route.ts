import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyShopSchema } from "@/lib/app-api/schemas";
import {
  StudyShopError,
  buyStudyItem,
  chooseStudyTheme,
  openStudyGift,
  saveStudyDrawing,
  saveStudyLook,
  studyShop,
  wearStudyAvatar,
} from "@/lib/app-api/studyCity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Je saldo, wat je al hebt, welke avatar en welk thema aan staan, en je figuur. */
export async function GET(request: Request) {
  try {
    const session = await requireStudyMember(request);
    return appJson(request, await studyShop(session.user.id));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

/**
 * `{ buy: "avatar:raket" }` of `{ buy: ["look:top.labojas", "look:shoes.geel"] }` kopen (een
 * lijst: alles of niets), `{ avatar }` aandoen (`null` = je foto, `figuur` = je figuur),
 * `{ theme }` kiezen, `{ look }` je figuur bewaren, `{ drawing, slot }` een tekening
 * bewaren (`{ avatar: "tekening", slot }` draagt ze), `{ gift, wear }` het hoedje van
 * oudejaarsnacht openen.
 */
export async function POST(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const input = appStudyShopSchema.parse(await readAppJson(request));
    if ("buy" in input) await buyStudyItem(session.user.id, input.buy);
    else if ("avatar" in input) await wearStudyAvatar(session.user.id, input.avatar, input.slot);
    else if ("theme" in input) await chooseStudyTheme(session.user.id, input.theme);
    else if ("drawing" in input) await saveStudyDrawing(session.user.id, input.drawing, input.slot);
    else if ("gift" in input) await openStudyGift(session.user.id, input.gift, input.wear);
    else await saveStudyLook(session.user.id, input.look);
    return appJson(request, await studyShop(session.user.id));
  } catch (error) {
    if (error instanceof StudyShopError) return appError(request, error.code, 400);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, POST, OPTIONS");
}
