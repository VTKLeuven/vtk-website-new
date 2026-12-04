/**
 * Sneltoetsen voor de SumUp-kassa naast de afhaalbalie (`SumUpKassa`):
 *
 * - `Space` stuurt het ticket naar de SumUp — enkel wanneer de focus niet op
 *   een knop/link of in een tekstveld staat, behalve in het lege scanveld van
 *   de balie (waar de cursor na elke scan automatisch staat). Zo kan een
 *   shifter na een kaartscan met één druk op de spatiebalk afrekenen zonder dat
 *   een naam tikken ("Jan Peeters") of de kaart-/QR-scanner in de weg zit.
 * - `Escape` breekt een lopende betaling op de SumUp af, zolang er geen
 *   dialoog open staat en geen ander onderdeel (zoals de suggestielijst) de
 *   toets al afhandelde.
 * - `Alt+1` t.e.m. `Alt+9` klikt de eerste 9 knoppen/tegels van de kassa
 *   (eerst de productknoppen "waarvoor", daarna de bedragtegels). We kijken
 *   naar `event.code` (`Digit1`–`Digit9`, `Numpad1`–`Numpad9`) zodat dit ook
 *   op een Belgisch AZERTY-toetsenbord en macOS werkt, en we negeren `AltGr`
 *   (`ctrlKey && altKey` op Windows).
 */

import type { CardTiles } from "@/lib/theokotCardTiles";

export const KASSA_SHORTCUT_SLOTS_MAX = 9;

export type KassaShortcutTarget =
  | { kind: "item"; index: number }
  | { kind: "amount"; index: number };

export type KassaShortcutAction =
  | { kind: "send" }
  | { kind: "cancel" }
  | { kind: "slot"; slot: number };

export type KassaKeyEvent = {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** `event.getModifierState("AltGraph")`: op Windows-AZERTY is AltGr een teken, geen sneltoets. */
  altGraph?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
};

export type KassaTargetElement = {
  tagName: string;
  isContentEditable?: boolean;
  role?: string | null;
  /** Het zoek-/scanveld van de afhaalbalie terwijl het leeg is. */
  isEmptyScannerInput?: boolean;
} | null;

export type KassaShortcutState = {
  /** Er staat een betaling open op de SumUp (`PENDING`). */
  busy: boolean;
  /** Er is iets te versturen (`total > 0 && !tooMuch && !busy && !pending`). */
  canSend: boolean;
  /** Er staat een modaal venster open (bv. de bevestiging voor digitale bonnetjes). */
  dialogOpen: boolean;
};

/**
 * Welke knoppen en tegels de sneltoetsen `Alt+1` t.e.m. `Alt+9` krijgen, in
 * leesvolgorde op de kassa: eerst de productknoppen, daarna de bedragtegels.
 */
export function kassaShortcutTargets(tiles: CardTiles): KassaShortcutTarget[] {
  const targets: KassaShortcutTarget[] = [];
  for (let index = 0; index < tiles.items.length && targets.length < KASSA_SHORTCUT_SLOTS_MAX; index++) {
    targets.push({ kind: "item", index });
  }
  for (let index = 0; index < tiles.amounts.length && targets.length < KASSA_SHORTCUT_SLOTS_MAX; index++) {
    targets.push({ kind: "amount", index });
  }
  return targets;
}

/** Sneltoetsnummer (1–9) voor een productknop, of `null` buiten de eerste 9. */
export function slotForItem(index: number): number | null {
  return index >= 0 && index < KASSA_SHORTCUT_SLOTS_MAX ? index + 1 : null;
}

/** Sneltoetsnummer (1–9) voor een bedragtegel, of `null` buiten de eerste 9. */
export function slotForAmount(tiles: CardTiles, index: number): number | null {
  if (index < 0) return null;
  const slot = tiles.items.length + index + 1;
  return slot <= KASSA_SHORTCUT_SLOTS_MAX ? slot : null;
}

const INTERACTIVE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A", "SUMMARY"]);
const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "menuitem",
  "option",
  "checkbox",
  "radio",
  "switch",
  "tab",
  "combobox",
  "textbox",
  "spinbutton",
]);

function canTriggerSpaceSend(target: KassaTargetElement): boolean {
  if (!target) return true;
  if (target.isEmptyScannerInput) return true;
  if (target.isContentEditable) return false;
  const tag = target.tagName.toUpperCase();
  if (INTERACTIVE_TAGS.has(tag)) return false;
  if (target.role && INTERACTIVE_ROLES.has(target.role.toLowerCase())) return false;
  return true;
}

const DIGIT_CODE = /^(?:Digit|Numpad)([1-9])$/;
const DIGIT_KEY = /^([1-9])$/;

function altDigitSlot(event: KassaKeyEvent): number | null {
  if (event.code) {
    const match = DIGIT_CODE.exec(event.code);
    return match ? Number(match[1]) : null;
  }
  const match = DIGIT_KEY.exec(event.key);
  return match ? Number(match[1]) : null;
}

/**
 * Herkent een sneltoets van de SumUp-kassa zonder de kaart-/QR-scanner of
 * gewone invoer te verstoren.
 */
export function matchKassaShortcut(
  event: KassaKeyEvent,
  target: KassaTargetElement,
  state: KassaShortcutState,
): KassaShortcutAction | null {
  if (event.defaultPrevented || event.repeat || event.isComposing || state.dialogOpen) return null;

  if (
    (event.key === " " || event.code === "Space") &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey
  ) {
    if (!state.canSend) return null;
    return canTriggerSpaceSend(target) ? { kind: "send" } : null;
  }

  if (
    event.key === "Escape" &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey
  ) {
    return state.busy ? { kind: "cancel" } : null;
  }

  if (
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altGraph &&
    !state.busy
  ) {
    const slot = altDigitSlot(event);
    if (slot !== null) return { kind: "slot", slot };
  }

  return null;
}
