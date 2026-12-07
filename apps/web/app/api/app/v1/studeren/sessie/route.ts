import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import type { AppStudyStopResult } from "@/lib/app-api/contract";
import { appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyActionSchema, appStudyStartSchema } from "@/lib/app-api/schemas";
import { landmarkGain, startStudySession, stopStudySession, updateStudySession } from "@/lib/app-api/study";
import { newAchievements, studyBuild } from "@/lib/app-api/studyCity";
import { studyOverview } from "@/lib/app-api/studyGroups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Gaan zitten, pauzeren, opstaan.
 *
 * Elk van de drie geeft het **volledige overzicht** terug en niet enkel wat er
 * veranderde. Dat scheelt de app een tweede aanvraag op precies het moment dat ze
 * iets moet tonen, en het houdt de zaal meteen actueel: wie start, ziet zichzelf
 * er staan.
 */
export async function POST(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const input = appStudyStartSchema.parse(await readAppJson(request));
    // Starten stuurt de groep bewust geen bericht meer (december 2026): wie in een
    // grote groep zat, kreeg er elke dag een, en dat zet iedereen uit.
    await startStudySession(session.user.id, input);

    return appJson(request, await studyOverview(request, session.user.id));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const input = appStudyActionSchema.parse(await readAppJson(request));
    await updateStudySession(session.user.id, input);
    return appJson(request, await studyOverview(request, session.user.id));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const now = new Date();
    const finished = await stopStudySession(session.user.id, now);
    const settled = finished?.settled ?? null;
    const build = settled ? await studyBuild(session.user.id, settled.id) : null;
    const result: AppStudyStopResult = {
      finishedSeconds: finished?.seconds ?? 0,
      subject: finished?.subject ?? null,
      build,
      tasks: settled?.tasks ?? [],
      reward: settled?.reward ?? null,
      achievements: build ? await newAchievements(session.user.id, now) : [],
      landmark: settled ? await landmarkGain(session.user.id, settled.id, now) : null,
      overview: await studyOverview(request, session.user.id),
    };
    return appJson(request, result);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, PATCH, DELETE, OPTIONS");
}
