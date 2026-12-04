import { describe, expect, it } from "vitest";
import {
  kassaShortcutTargets,
  matchKassaShortcut,
  slotForAmount,
  slotForItem,
  type KassaKeyEvent,
  type KassaShortcutState,
  type KassaTargetElement,
} from "@/lib/theokotCardShortcuts";
import type { CardTiles } from "@/lib/theokotCardTiles";

const key = (k: string, overrides: Partial<KassaKeyEvent> = {}): KassaKeyEvent => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...overrides,
});

const readyState: KassaShortcutState = { busy: false, canSend: true, dialogOpen: false };
const busyState: KassaShortcutState = { busy: true, canSend: false, dialogOpen: false };

const body: KassaTargetElement = { tagName: "BODY" };
const emptyScanner: KassaTargetElement = { tagName: "INPUT", isEmptyScannerInput: true };
const typingScanner: KassaTargetElement = { tagName: "INPUT", isEmptyScannerInput: false };

describe("kassaShortcutTargets en slot-nummers", () => {
  it("nummert eerst de productknoppen en vult aan met bedragtegels tot 9", () => {
    const tiles: CardTiles = {
      amounts: [50, 100, 150, 200, 250],
      items: [
        { label: "worstenbroodje", cents: 150 },
        { label: "cola", cents: 150 },
        { label: "snack", cents: null },
      ],
    };

    expect(kassaShortcutTargets(tiles)).toEqual([
      { kind: "item", index: 0 },
      { kind: "item", index: 1 },
      { kind: "item", index: 2 },
      { kind: "amount", index: 0 },
      { kind: "amount", index: 1 },
      { kind: "amount", index: 2 },
      { kind: "amount", index: 3 },
      { kind: "amount", index: 4 },
    ]);
    expect(slotForItem(0)).toBe(1);
    expect(slotForItem(2)).toBe(3);
    expect(slotForAmount(tiles, 0)).toBe(4);
    expect(slotForAmount(tiles, 4)).toBe(8);
  });

  it("begrenst op 9 sneltoetsen wanneer er meer knoppen en tegels zijn", () => {
    const tiles: CardTiles = {
      amounts: [50, 100, 150],
      items: Array.from({ length: 10 }, (_, i) => ({ label: `item ${i + 1}`, cents: 100 })),
    };

    expect(kassaShortcutTargets(tiles)).toHaveLength(9);
    expect(slotForItem(8)).toBe(9);
    expect(slotForItem(9)).toBeNull();
    expect(slotForAmount(tiles, 0)).toBeNull();
  });

  it("begint bij 1 op de bedragtegels zonder productknoppen", () => {
    const tiles: CardTiles = { amounts: [50, 100, 150], items: [] };
    expect(slotForAmount(tiles, 0)).toBe(1);
    expect(slotForAmount(tiles, 2)).toBe(3);
  });
});

describe("matchKassaShortcut: Spatie om te sturen", () => {
  it("stuurt naar de SumUp vanaf de pagina of vanuit het lege scanveld", () => {
    expect(matchKassaShortcut(key(" ", { code: "Space" }), body, readyState)).toEqual({ kind: "send" });
    expect(matchKassaShortcut(key(" ", { code: "Space" }), null, readyState)).toEqual({ kind: "send" });
    expect(matchKassaShortcut(key(" ", { code: "Space" }), emptyScanner, readyState)).toEqual({ kind: "send" });
  });

  it("kaapt Spatie niet tijdens het tikken, op een knop of zonder bedrag", () => {
    expect(matchKassaShortcut(key(" ", { code: "Space" }), typingScanner, readyState)).toBeNull();
    expect(matchKassaShortcut(key(" ", { code: "Space" }), { tagName: "INPUT" }, readyState)).toBeNull();
    expect(matchKassaShortcut(key(" ", { code: "Space" }), { tagName: "TEXTAREA" }, readyState)).toBeNull();
    expect(matchKassaShortcut(key(" ", { code: "Space" }), { tagName: "BUTTON" }, readyState)).toBeNull();
    expect(matchKassaShortcut(key(" ", { code: "Space" }), { tagName: "A" }, readyState)).toBeNull();
    expect(
      matchKassaShortcut(key(" ", { code: "Space" }), { tagName: "DIV", role: "option" }, readyState),
    ).toBeNull();
    expect(
      matchKassaShortcut(key(" ", { code: "Space" }), { tagName: "DIV", isContentEditable: true }, readyState),
    ).toBeNull();
    expect(matchKassaShortcut(key(" ", { code: "Space" }), emptyScanner, { ...readyState, canSend: false })).toBeNull();
    expect(matchKassaShortcut(key(" ", { code: "Space" }), emptyScanner, { ...readyState, dialogOpen: true })).toBeNull();
    expect(matchKassaShortcut(key(" ", { code: "Space", repeat: true }), emptyScanner, readyState)).toBeNull();
  });
});

describe("matchKassaShortcut: Escape om af te breken", () => {
  it("breekt enkel een lopende betaling af zonder open dialoog of eerdere afhandeling", () => {
    expect(matchKassaShortcut(key("Escape"), emptyScanner, busyState)).toEqual({ kind: "cancel" });
    expect(matchKassaShortcut(key("Escape"), emptyScanner, readyState)).toBeNull();
    expect(matchKassaShortcut(key("Escape"), emptyScanner, { ...busyState, dialogOpen: true })).toBeNull();
    expect(matchKassaShortcut(key("Escape", { defaultPrevented: true }), emptyScanner, busyState)).toBeNull();
  });
});

describe("matchKassaShortcut: Alt+1..9 voor knoppen en tegels", () => {
  it("werkt via event.code op Belgisch AZERTY, macOS en numpad", () => {
    // Belgisch AZERTY geeft bv. "&" of "é", macOS Option+1 geeft "¡".
    expect(matchKassaShortcut(key("&", { code: "Digit1", altKey: true }), emptyScanner, readyState)).toEqual({
      kind: "slot",
      slot: 1,
    });
    expect(matchKassaShortcut(key("¡", { code: "Digit1", altKey: true }), emptyScanner, readyState)).toEqual({
      kind: "slot",
      slot: 1,
    });
    expect(matchKassaShortcut(key("9", { code: "Numpad9", altKey: true }), typingScanner, readyState)).toEqual({
      kind: "slot",
      slot: 9,
    });
    expect(matchKassaShortcut(key("3", { altKey: true }), emptyScanner, readyState)).toEqual({
      kind: "slot",
      slot: 3,
    });
  });

  it("negeert AltGr, 0, bezige SumUp en toetsen van de kaart- of QR-scanner", () => {
    // AltGr op Windows-AZERTY (bv. @ op Digit2) zet ctrlKey + altKey of altGraph.
    expect(
      matchKassaShortcut(key("@", { code: "Digit2", altKey: true, ctrlKey: true }), typingScanner, readyState),
    ).toBeNull();
    expect(
      matchKassaShortcut(key("@", { code: "Digit2", altKey: true, altGraph: true }), typingScanner, readyState),
    ).toBeNull();
    expect(matchKassaShortcut(key("0", { code: "Digit0", altKey: true }), emptyScanner, readyState)).toBeNull();
    expect(matchKassaShortcut(key("1", { code: "Digit1", altKey: true }), emptyScanner, busyState)).toBeNull();
    expect(
      matchKassaShortcut(key("1", { code: "Digit1", altKey: true }), emptyScanner, { ...readyState, dialogOpen: true }),
    ).toBeNull();

    // Scanner-tekens zonder modifier raken nooit een sneltoets.
    for (const char of ["1", "r", ";", ".", "Enter"]) {
      expect(matchKassaShortcut(key(char), emptyScanner, readyState)).toBeNull();
    }
  });
});
