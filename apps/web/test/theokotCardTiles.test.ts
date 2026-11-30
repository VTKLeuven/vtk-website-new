import { describe, expect, it } from "vitest";
import {
  addCardLine,
  cardLinesNote,
  cardLinesTotal,
  cardTilesFromForm,
  CARD_TILE_AMOUNTS_MAX,
  DEFAULT_CARD_TILES,
  parseCardTiles,
} from "@/lib/theokotCardTiles";

describe("parseCardTiles", () => {
  it("valt terug op de standaard zonder instelling", () => {
    expect(parseCardTiles(null)).toEqual(DEFAULT_CARD_TILES);
    expect(parseCardTiles("rommel")).toEqual(DEFAULT_CARD_TILES);
  });

  it("sorteert bedragen, laat dubbels en onzin weg, en houdt een prijs optioneel", () => {
    expect(
      parseCardTiles({
        amounts: [150, 50, 150, -1, 2.5, 100_01],
        items: [{ label: " cola ", cents: 150 }, { label: "snack", cents: null }, { label: "" }, { cents: 100 }],
      }),
    ).toEqual({
      amounts: [50, 150],
      items: [
        { label: "cola", cents: 150 },
        { label: "snack", cents: null },
      ],
    });
  });
});

describe("cardTilesFromForm", () => {
  it("leest bedragen en knoppen, met en zonder prijs, en slaat lege rijen over", () => {
    expect(
      cardTilesFromForm({
        amounts: ["1,50", "0.5", "", "1,5"],
        labels: ["cola", "snack", "", "koffie"],
        prices: ["1,50", "", "", "1"],
      }),
    ).toEqual({
      ok: true,
      tiles: {
        amounts: [50, 150],
        items: [
          { label: "cola", cents: 150 },
          { label: "snack", cents: null },
          { label: "koffie", cents: 100 },
        ],
      },
    });
  });

  it("zegt wat er misloopt", () => {
    expect(cardTilesFromForm({ amounts: ["2,555"], labels: [], prices: [] })).toEqual({
      ok: false,
      error: "INVALID_TILE_AMOUNT",
    });
    expect(cardTilesFromForm({ amounts: ["150"], labels: [], prices: [] })).toEqual({
      ok: false,
      error: "INVALID_TILE_AMOUNT",
    });
    expect(
      cardTilesFromForm({
        amounts: Array.from({ length: CARD_TILE_AMOUNTS_MAX + 1 }, (_, i) => String(i + 1)),
        labels: [],
        prices: [],
      }),
    ).toEqual({ ok: false, error: "TOO_MANY_TILES" });
    expect(cardTilesFromForm({ amounts: [], labels: [""], prices: ["1,50"] })).toEqual({
      ok: false,
      error: "ITEM_LABEL_REQUIRED",
    });
    expect(cardTilesFromForm({ amounts: [], labels: ["cola"], prices: ["gratis"] })).toEqual({
      ok: false,
      error: "INVALID_ITEM_PRICE",
    });
    expect(cardTilesFromForm({ amounts: [], labels: ["Cola", "cola"], prices: ["", ""] })).toEqual({
      ok: false,
      error: "DUPLICATE_ITEM",
    });
  });
});

describe("het kassaticket", () => {
  it("maakt van twee keer cola één regel 2×, en houdt een ander bedrag apart", () => {
    let lines = addCardLine([], { label: "cola", unitCents: 150 });
    lines = addCardLine(lines, { label: "Cola", unitCents: 150 });
    lines = addCardLine(lines, { label: "cola", unitCents: 200 });
    lines = addCardLine(lines, { label: null, unitCents: 50 });
    expect(lines).toEqual([
      { label: "cola", unitCents: 150, quantity: 2 },
      { label: "cola", unitCents: 200, quantity: 1 },
      { label: null, unitCents: 50, quantity: 1 },
    ]);
    expect(cardLinesTotal(lines)).toBe(550);
  });

  it("zet de namen in de notitie, en een regel zonder naam niet", () => {
    expect(
      cardLinesNote([
        { label: "cola", unitCents: 150, quantity: 2 },
        { label: null, unitCents: 50, quantity: 1 },
        { label: "koffie", unitCents: 100, quantity: 1 },
      ]),
    ).toBe("2× cola, koffie");
    expect(cardLinesNote([{ label: null, unitCents: 50, quantity: 1 }])).toBeNull();
    expect(cardLinesNote([])).toBeNull();
  });
});
