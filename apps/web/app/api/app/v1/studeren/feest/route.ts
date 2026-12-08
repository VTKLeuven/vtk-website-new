import { corsPreflight } from "@/lib/cors";
import { appLocaleFrom, type AppStudyFestivityResponse } from "@/lib/app-api/contract";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { loadFestivity } from "@/lib/app-api/studyFestivity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Wat er vandaag op het eiland van samen blokken staat: de jobfair, de 24 urenloop of het
 * galabal. Zonder login, want het is een gepubliceerd evenement; zie `lib/app-api/studyFestivity.ts`.
 */
export async function GET(request: Request) {
  try {
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    const body: AppStudyFestivityResponse = { festivity: await loadFestivity(new Date(), locale) };
    return appJson(request, body);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
