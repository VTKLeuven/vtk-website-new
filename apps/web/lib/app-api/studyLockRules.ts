import { STUDY_BUILDINGS } from "@/lib/app-api/contract";

/** Per gebouw de prijs in bakstenen om het te ontgrendelen; wat er niet in staat, is open. */
export type BuildingLocks = Record<string, number>;

export const MAX_LOCK_PRICE = 100_000;

/** Enkel bestaande gebouwen met een prijs van minstens één baksteen; de rest valt weg. */
export function parseBuildingLocks(value: unknown): BuildingLocks {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: BuildingLocks = {};
  for (const { key } of STUDY_BUILDINGS) {
    const raw = (value as Record<string, unknown>)[key];
    const price = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
    if (Number.isInteger(price) && price > 0) out[key] = Math.min(price, MAX_LOCK_PRICE);
  }
  return out;
}
