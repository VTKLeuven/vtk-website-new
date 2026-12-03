/**
 * Waar de open lijst van een kiezer (`SearchPicker`, `AccountingCodePicker`)
 * komt, en hoe hoog ze mag zijn.
 *
 * Eerst stond hier een vaste drempel: minder dan 320 px onder de knop, en er is
 * meer plaats boven, dan naar boven. Maar de lijst is ruim 400 px hoog, en op
 * een laptop van 1366 x 640 (met de zoom van 90%) opende de kiezer op
 * /admin/groepsadressen/accounts naar boven met haar bovenste rand buiten het
 * scherm en onder de vaste kop. Nu meten we de plaats aan beide kanten, tellen
 * we de vaste kop van de site mee, en krimpt de lijst wanneer ze aan geen enkele
 * kant past.
 *
 * `getBoundingClientRect` en `innerHeight` zijn zichtbare pixels; de hoogte die
 * we teruggeven is een CSS-hoogte, dus die delen we door de zoom
 * (`rect.height / offsetHeight`, zie CLAUDE.md over de zoom van 90%).
 */

/** Hoe hoog de open lijst ongeveer is in CSS-pixels: tot 360 px opties, plus het zoekveld. */
export const PICKER_POPOVER_HEIGHT = 410;

/** Zo klein wordt de lijst nooit, ook niet als er minder plaats is: anders zie je er één rij van. */
const MIN_HEIGHT = 180;

/** Afstand tussen knop en lijst (6 px) plus wat lucht tot de rand van het scherm. */
const GAP = 14;

export type PickerPlacement = {
  placement: "top" | "bottom";
  /** CSS-hoogte voor de lijst, of `null` wanneer ze op haar volle hoogte past. */
  maxHeight: number | null;
};

/**
 * Het stuk van het scherm waarin de open lijst te zien is: het venster, of de
 * dichtste voorouder die afsnijdt (de scrollende inhoud van een modal).
 */
function visibleBounds(element: HTMLElement): { top: number; bottom: number; clipped: boolean } {
  for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
    if (getComputedStyle(node).overflowY === "visible") continue;
    const rect = node.getBoundingClientRect();
    return { top: Math.max(0, rect.top), bottom: Math.min(window.innerHeight, rect.bottom), clipped: true };
  }
  return { top: 0, bottom: window.innerHeight, clipped: false };
}

export function pickerPlacement(root: HTMLElement): PickerPlacement {
  const rect = root.getBoundingClientRect();
  const scale = root.offsetHeight > 0 ? rect.height / root.offsetHeight : 1;
  const bounds = visibleBounds(root);
  // De vaste kop van de site ligt over de bovenkant van het venster; wat
  // daaronder valt, zie je niet. In een modal telt enkel de modal.
  const header = bounds.clipped
    ? 0
    : Math.max(0, document.querySelector(".vtk-site-header")?.getBoundingClientRect().bottom ?? 0);

  const need = PICKER_POPOVER_HEIGHT * scale;
  const gap = GAP * scale;
  const below = bounds.bottom - rect.bottom - gap;
  const above = rect.top - Math.max(bounds.top, header) - gap;

  // In een scrollende container is wat eronder valt nog te bereiken, wat
  // erboven valt niet: daar enkel naar boven wanneer de hele lijst er past.
  const up = below < need && above > below && (!bounds.clipped || above >= need);
  const room = up ? above : below;
  return {
    placement: up ? "top" : "bottom",
    maxHeight: room >= need ? null : Math.max(MIN_HEIGHT, Math.floor(room / scale)),
  };
}
