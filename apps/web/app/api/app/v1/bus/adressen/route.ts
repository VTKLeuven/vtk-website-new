import { corsPreflight } from "@/lib/cors";
import { searchAddresses } from "@/lib/delijn/addresses";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import type { AppBusAddresses } from "@/lib/app-api/contract";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Een adres zoeken (`?q=naamsestraat 80`), voor de bus bij "Naar huis". Zonder
 * login; zie `lib/delijn/addresses.ts`.
 */
export async function GET(request: Request) {
  try {
    const q = new URL(request.url).searchParams.get("q") ?? "";
    const body: AppBusAddresses = { addresses: await searchAddresses(q) };
    return appJson(request, body);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
