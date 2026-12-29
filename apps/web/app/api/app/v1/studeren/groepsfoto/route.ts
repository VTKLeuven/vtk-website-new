import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyPhotoSchema } from "@/lib/app-api/schemas";
import { studyPhoto } from "@/lib/app-api/studyPhoto";
import { RateLimiter } from "@/lib/contactForm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Een foto kost een paar honderd milliseconden rekenwerk; niemand opent er zoveel. */
const limiter = new RateLimiter(60, 60 * 1000);
/** Honderdvijftig figuren zijn meer dan de 64 kB van een gewone aanvraag. */
const MAX_BODY = 128 * 1024;

/** De groepsfoto van de figuren in de body, uit de cache of nu getekend. */
export async function POST(request: Request) {
  try {
    const session = await requireStudyMember(request);
    if (!limiter.take(session.user.id)) return appError(request, "TOO_SOON", 429);
    const { members } = appStudyPhotoSchema.parse(await readAppJson(request, MAX_BODY));
    return appJson(request, await studyPhoto(members));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
