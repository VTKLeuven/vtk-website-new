import type { TicketDesignSnapshot } from "../design";

/** De kleuren van de site (`--navy`, `--yellow`): een pas zonder eigen
 * kleuren ziet eruit als de donkere banden en de paginakop. */
const NAVY = "#0E1A36";
const YELLOW = "#FFD23F";
const WHITE = "#FFFFFF";
const INK = "#0A0F1F";
const BLACK = "#000000";

/** De standaardgrond van het ticketontwerp, nu en van voor november 2026. Die
 * is voor papier gekozen; op een pas oogt ze als een vaal grijs vlak. */
const PAPER_GROUNDS = new Set(["#EFF2F8", "#F8F8F5"]);

/** Wat WCAG vraagt voor gewone tekst; de labels op een pas zijn klein. */
const MIN_CONTRAST = 4.5;

function channel(byte: number): number {
  const c = byte / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((value >> 16) & 255) + 0.7152 * channel((value >> 8) & 255) + 0.0722 * channel(value & 255);
}

export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

export type WalletColours = {
  background: string;
  foreground: string;
  label: string;
  /** Donkere grond: dan hoort het lichte VTK-logo erop, niet het gele schild. */
  dark: boolean;
};

/**
 * De kleuren van een walletpas. Het ticketontwerp is gemaakt voor de pdf, en
 * daar gaat het mis op een pas: de accentkleur wordt er de kleur van elk label
 * (EVENT, DATUM, LOCATIE), en geel op de lichte standaardgrond haalt 1,3:1.
 *
 * - Een event zonder eigen grond krijgt een navy pas: witte tekst, gele
 *   labels, of de eigen accentkleur wanneer die op navy leesbaar is.
 * - Een event met een eigen grond houdt die. Een tekst- of accentkleur die er
 *   geen 4,5:1 tegen haalt, wijkt voor wit of inkt, wat het best leest.
 */
export function walletColours(design: Pick<TicketDesignSnapshot, "backgroundColor" | "textColor" | "accentColor">): WalletColours {
  const accent = design.accentColor.toUpperCase();
  if (PAPER_GROUNDS.has(design.backgroundColor.toUpperCase())) {
    return {
      background: NAVY,
      foreground: WHITE,
      label: contrastRatio(accent, NAVY) >= MIN_CONTRAST ? accent : YELLOW,
      dark: true,
    };
  }

  const background = design.backgroundColor.toUpperCase();
  // Op een middengrijze grond haalt onze inkt net geen 4,5:1, puur zwart wel;
  // wit of zwart haalt het op elke grond.
  const dark = contrastRatio(INK, background) >= MIN_CONTRAST ? INK : BLACK;
  const fallback = contrastRatio(WHITE, background) >= contrastRatio(dark, background) ? WHITE : dark;
  const text = design.textColor.toUpperCase();
  const foreground = contrastRatio(text, background) >= MIN_CONTRAST ? text : fallback;
  return {
    background,
    foreground,
    label: contrastRatio(accent, background) >= MIN_CONTRAST ? accent : foreground,
    dark: luminance(background) < 0.18,
  };
}
