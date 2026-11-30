/**
 * De tegels van de SumUp-kassa aan de afhaalbalie: welke bedragen er als tegel
 * staan, en welke knoppen er voor "waarvoor" staan (koffie, cola), elk met een
 * prijs of zonder. Wie Theokot beheert, zet ze in Theokot › Instellingen; ze
 * staan in `Setting` onder {@link CARD_TILES_SETTING_KEY}.
 *
 * Ook de regels van de kassa zelf staan hier: wat er bij een bestelling
 * bijkomt, hoe twee keer cola één regel "2× cola" wordt, en welke notitie er
 * mee naar de betaling gaat.
 *
 * Zie docs/design-decisions.md, "Afhaalbalie: betalen met SumUp".
 */

import { CARD_NOTE_MAX, CARD_PAYMENT_MAX_CENTS, parseEuroCents } from "@/lib/theokotCardPayment";

export const CARD_TILES_SETTING_KEY = "theokot.cardTiles";

/** Een knop voor "waarvoor". Met een prijs kiest hij ook het bedrag; zonder enkel de naam. */
export type CardTileItem = { label: string; cents: number | null };

export type CardTiles = {
  /** De bedragen als tegel, van klein naar groot. */
  amounts: number[];
  /** De knoppen voor "waarvoor", in de volgorde van het beheer. */
  items: CardTileItem[];
};

/** Drie rijen van drie, waarvan één de tegel "Ander…": zoveel past er in de kassa. */
export const CARD_TILE_AMOUNTS_MAX = 8;
export const CARD_TILE_ITEMS_MAX = 12;
/** Een woord of twee: het staat op een knop van een kassa van 340 pixels breed. */
export const CARD_TILE_LABEL_MAX = 24;

/**
 * Zonder instelling: de bedragen die aan een toog het vaakst bijkomen, en geen
 * knoppen voor "waarvoor". Wat Theokot verkoopt en wat het kost, weet de code
 * niet; dat zet Theokot zelf.
 */
export const DEFAULT_CARD_TILES: CardTiles = { amounts: [50, 100, 150, 200, 250], items: [] };

const validCents = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0 && value <= CARD_PAYMENT_MAX_CENTS;

/** Leest de instelling zoals ze bewaard is; wat niet klopt, valt weg. */
export function parseCardTiles(value: unknown): CardTiles {
  if (!value || typeof value !== "object" || Array.isArray(value)) return DEFAULT_CARD_TILES;
  const record = value as { amounts?: unknown; items?: unknown };
  const amounts = Array.isArray(record.amounts)
    ? [...new Set(record.amounts.filter(validCents))].sort((a, b) => a - b).slice(0, CARD_TILE_AMOUNTS_MAX)
    : DEFAULT_CARD_TILES.amounts;
  const items: CardTileItem[] = [];
  if (Array.isArray(record.items)) {
    for (const raw of record.items) {
      if (!raw || typeof raw !== "object") continue;
      const { label, cents } = raw as { label?: unknown; cents?: unknown };
      if (typeof label !== "string" || !label.trim()) continue;
      items.push({ label: label.trim().slice(0, CARD_TILE_LABEL_MAX), cents: validCents(cents) ? cents : null });
      if (items.length >= CARD_TILE_ITEMS_MAX) break;
    }
  }
  return { amounts, items };
}

export type CardTilesFormError =
  | "INVALID_TILE_AMOUNT"
  | "TOO_MANY_TILES"
  | "INVALID_ITEM_PRICE"
  | "ITEM_LABEL_REQUIRED"
  | "DUPLICATE_ITEM"
  | "TOO_MANY_ITEMS";

/**
 * Het formulier in Instellingen: een lijst bedragen, en per knop een naam en
 * een prijs die leeg mag blijven. Lege rijen tellen niet; een bedrag dat twee
 * keer staat, één keer.
 */
export function cardTilesFromForm(input: {
  amounts: string[];
  labels: string[];
  prices: string[];
}): { ok: true; tiles: CardTiles } | { ok: false; error: CardTilesFormError } {
  const amounts: number[] = [];
  for (const raw of input.amounts) {
    if (!raw.trim()) continue;
    const cents = parseEuroCents(raw);
    if (cents === null || cents > CARD_PAYMENT_MAX_CENTS) return { ok: false, error: "INVALID_TILE_AMOUNT" };
    if (!amounts.includes(cents)) amounts.push(cents);
  }
  if (amounts.length > CARD_TILE_AMOUNTS_MAX) return { ok: false, error: "TOO_MANY_TILES" };

  const items: CardTileItem[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < input.labels.length; index++) {
    const label = (input.labels[index] ?? "").replace(/\s+/g, " ").trim().slice(0, CARD_TILE_LABEL_MAX);
    const priceText = (input.prices[index] ?? "").trim();
    if (!label && !priceText) continue;
    if (!label) return { ok: false, error: "ITEM_LABEL_REQUIRED" };
    let cents: number | null = null;
    if (priceText) {
      cents = parseEuroCents(priceText);
      if (cents === null || cents > CARD_PAYMENT_MAX_CENTS) return { ok: false, error: "INVALID_ITEM_PRICE" };
    }
    const key = label.toLocaleLowerCase("nl-BE");
    if (seen.has(key)) return { ok: false, error: "DUPLICATE_ITEM" };
    seen.add(key);
    items.push({ label, cents });
  }
  if (items.length > CARD_TILE_ITEMS_MAX) return { ok: false, error: "TOO_MANY_ITEMS" };

  return { ok: true, tiles: { amounts: amounts.sort((a, b) => a - b), items } };
}

/** Een regel op het kassaticket, naast de bestelling: "2× cola, € 3,00". */
export type CardLine = { label: string | null; unitCents: number; quantity: number };

/** Telt een regel bij het ticket. Dezelfde naam met hetzelfde bedrag wordt "2×". */
export function addCardLine(lines: CardLine[], line: { label: string | null; unitCents: number }): CardLine[] {
  const label = line.label?.replace(/\s+/g, " ").trim() || null;
  const key = label?.toLocaleLowerCase("nl-BE") ?? null;
  const index = lines.findIndex(
    (existing) =>
      existing.unitCents === line.unitCents && (existing.label?.toLocaleLowerCase("nl-BE") ?? null) === key,
  );
  if (index === -1) return [...lines, { label, unitCents: line.unitCents, quantity: 1 }];
  return lines.map((existing, i) => (i === index ? { ...existing, quantity: existing.quantity + 1 } : existing));
}

export function cardLinesTotal(lines: CardLine[]): number {
  return lines.reduce((sum, line) => sum + line.unitCents * line.quantity, 0);
}

/**
 * De notitie die mee naar de betaling gaat, zoals het overzicht ze toont:
 * "2× cola, koffie". Een regel zonder naam staat er niet in (het bedrag staat
 * al bij de betaling); zonder namen geen notitie.
 */
export function cardLinesNote(lines: CardLine[]): string | null {
  const parts = lines
    .filter((line) => line.label)
    .map((line) => (line.quantity > 1 ? `${line.quantity}× ${line.label}` : line.label!));
  const note = parts.join(", ");
  return note ? note.slice(0, CARD_NOTE_MAX) : null;
}
