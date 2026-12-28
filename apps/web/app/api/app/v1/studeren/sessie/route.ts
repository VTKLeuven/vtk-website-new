import { z } from "zod";

import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import type { AppStudyStopResult } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyActionSchema, appStudyForgottenBreakSchema, appStudyStartSchema } from "@/lib/app-api/schemas";
import { actionApplies, actionMoment, landmarkGain, startStudySession, stopStudySession, updateStudySession } from "@/lib/app-api/study";
import { StudyBuildingLockedError } from "@/lib/app-api/studyLocks";
import { addForgottenBreak, StudySittingError } from "@/lib/app-api/studySittings";
import { newAchievements, studyBuild } from "@/lib/app-api/studyCity";
import { isAppRequest } from "@/lib/app-api/usage";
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
 *
 * Pauzeren, hervatten en stoppen kunnen een moment en een gebouw meekrijgen (`at` en
 * `build`, bij stoppen in de query): de app deed ze dan zonder netwerk en stuurt ze nu
 * door (`actionMoment`, `actionApplies`). Beginnen vraagt altijd netwerk.
 *
 * `forgotBreak` zet een vergeten pauze in wat nu loopt (28 december 2026, intake #74).
 */
export async function POST(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const input = appStudyStartSchema.parse(await readAppJson(request));
    // Starten stuurt de groep bewust geen bericht meer (december 2026): wie in een
    // grote groep zat, kreeg er elke dag een, en dat zet iedereen uit.
    await startStudySession(session.user.id, { ...input, fromApp: isAppRequest(request) });

    return appJson(request, await studyOverview(request, session.user.id));
  } catch (error) {
    if (error instanceof StudyBuildingLockedError) return appError(request, "LOCKED", 400);
    return appErrorResponse(request, error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const input = z.union([appStudyForgottenBreakSchema, appStudyActionSchema]).parse(await readAppJson(request));
    if (input.action === "forgotBreak") {
      await addForgottenBreak(session.user.id, { from: new Date(input.from), to: new Date(input.to) });
      return appJson(request, await studyOverview(request, session.user.id));
    }
    if (await actionApplies(session.user.id, input.build)) {
      await updateStudySession(session.user.id, input, await actionMoment(session.user.id, input.at, new Date()));
    }
    return appJson(request, await studyOverview(request, session.user.id));
  } catch (error) {
    if (error instanceof StudySittingError) {
      return appError(request, error.code, error.code === "NOT_FOUND" ? 404 : error.code === "AWAY" ? 409 : 400);
    }
    return appErrorResponse(request, error);
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const now = new Date();
    const query = new URL(request.url).searchParams;
    const finished = (await actionApplies(session.user.id, query.get("build")))
      ? await stopStudySession(session.user.id, await actionMoment(session.user.id, query.get("at"), now))
      : null;
    const settled = finished?.settled ?? null;
    const build = settled ? await studyBuild(session.user.id, settled.id) : null;
    const fresh = build ? await newAchievements(session.user.id, now) : null;
    const result: AppStudyStopResult = {
      finishedSeconds: finished?.seconds ?? 0,
      subject: finished?.subject ?? null,
      build,
      tasks: settled?.tasks ?? [],
      reward: settled?.reward ?? null,
      achievements: fresh?.achievements ?? [],
      tiers: fresh?.tiers ?? [],
      earned: fresh?.earned ?? [],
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
