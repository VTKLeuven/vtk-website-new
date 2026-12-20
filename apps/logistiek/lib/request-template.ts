/**
 * Sjablonen (M17) met materiaal uit de loods en uit het depot van de provincie
 * (D15), los van de database: lijnen samenvoegen en nakijken voor ze in een
 * sjabloon gaan, en een sjabloon toepassen op "Jouw aanvraag" (en weer
 * weghalen, M4). Ook in de browser te gebruiken: geen `server-only`. Getest in
 * `test/request-template.test.ts`.
 *
 * Een lijn uit de loods wijst naar `UitleenItem.id`, een lijn uit het depot naar
 * `ProvincieItem.id`; ze staan in twee aparte lijsten, zoals in een aanvraag.
 */

// ---------------------------------------------------------------------------
// Lijnen die in een sjabloon gaan
// ---------------------------------------------------------------------------

/**
 * Dubbele lijnen opgeteld, lijnen zonder id of met een aantal onder 1 weg. Twee
 * keer hetzelfde in één sjabloon botst anders op de unieke index, met een
 * databasefout in plaats van een nette melding. Geldt voor de loods en het
 * depot op dezelfde manier.
 */
export function mergeTemplateLines(rows: ReadonlyArray<{ id: unknown; quantity: unknown }>): Array<{
  id: string;
  quantity: number;
}> {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    const quantity = typeof row.quantity === 'number' ? row.quantity : Number.parseInt(String(row.quantity ?? ''), 10);
    if (!id || !Number.isInteger(quantity) || quantity < 1) continue;
    totals.set(id, (totals.get(id) ?? 0) + quantity);
  }
  return [...totals.entries()].map(([id, quantity]) => ({ id, quantity }));
}

/**
 * Een JSON-lijst uit een verborgen veld van een formulier, met de id onder
 * `key` (`itemId` voor de loods, `provincieItemId` voor het depot). Wat geen
 * lijst is, wordt een lege lijst; de lijnen gaan door `mergeTemplateLines`.
 */
export function parseTemplateLinesJson(raw: unknown, key: string): Array<{ id: string; quantity: number }> {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    return mergeTemplateLines(
      parsed.map((row) => {
        const entry = (row ?? {}) as Record<string, unknown>;
        return { id: entry[key], quantity: entry.quantity };
      })
    );
  } catch {
    return [];
  }
}

/** Het maximum per aanvraag van de provincie; `null` of 0 is bij hen "geen maximum". */
export function depotMaxOf(maxPerCustomer: number | null | undefined): number | null {
  return typeof maxPerCustomer === 'number' && maxPerCustomer > 0 ? maxPerCustomer : null;
}

/** Een artikel van de provincie zoals de controle van een sjabloon het nodig heeft. */
export type TemplateDepotArticle = {
  id: string;
  name: string;
  maxPerCustomer: number | null;
  /** `missingSince` is gezet: de nachtelijke ronde vond het niet meer. */
  missing: boolean;
};

export type CheckedTemplateDepotLines = {
  /** Wat in het sjabloon mag, afgetopt op het maximum. */
  lines: Array<{ provincieItemId: string; quantity: number }>;
  /** Niet meer in de catalogus van de provincie, of onbekend: de naam als we ze kennen, anders de id. */
  gone: string[];
  /** Afgetopt op het maximum van de provincie. */
  capped: Array<{ name: string; max: number }>;
};

/**
 * De depotlijnen van een sjabloon nakijken, op elke weg waarlangs ze erin komen
 * (de editor, een aanvraag, het mandje op /materiaal):
 *
 * - een artikel dat niet bestaat of verdwenen is (`missingSince`), staat in
 *   `gone`; wat de actie ermee doet (weigeren of weglaten en zeggen), beslist
 *   zij;
 * - meer dan het maximum van de provincie wordt dat maximum, en staat in
 *   `capped`. Afgetopt en niet geweigerd: een sjabloon is een vertrekpunt en
 *   geen aanvraag, het maximum kan elke nacht veranderen, en toepassen en
 *   indienen kijken het opnieuw na.
 */
export function checkTemplateDepotLines(
  lines: ReadonlyArray<{ id: string; quantity: number }>,
  articles: ReadonlyMap<string, TemplateDepotArticle>
): CheckedTemplateDepotLines {
  const result: CheckedTemplateDepotLines = { lines: [], gone: [], capped: [] };
  for (const line of mergeTemplateLines(lines)) {
    const article = articles.get(line.id);
    if (!article || article.missing) {
      result.gone.push(article?.name ?? line.id);
      continue;
    }
    const max = depotMaxOf(article.maxPerCustomer);
    if (max !== null && line.quantity > max) {
      result.capped.push({ name: article.name, max });
      result.lines.push({ provincieItemId: line.id, quantity: max });
    } else {
      result.lines.push({ provincieItemId: line.id, quantity: line.quantity });
    }
  }
  return result;
}

/** `"a"`, `"a" en "b"`, `"a", "b" en "c"`. */
export function quotedList(names: readonly string[], and = 'en'): string {
  const quoted = names.map((name) => `"${name}"`);
  if (quoted.length <= 1) return quoted.join('');
  return `${quoted.slice(0, -1).join(', ')} ${and} ${quoted[quoted.length - 1]}`;
}

/**
 * Wat het beheer na het bewaren van een sjabloon nog moet weten over de
 * depotlijnen: wat weggelaten is en wat afgetopt. Leeg wanneer alles bleef zoals
 * het was. Enkel Nederlands: het beheer is dat ook.
 */
export function templateDepotNotes(checked: Pick<CheckedTemplateDepotLines, 'gone' | 'capped'>): string {
  const notes: string[] = [];
  if (checked.gone.length > 0) {
    notes.push(
      `${quotedList(checked.gone)} ${checked.gone.length === 1 ? 'staat' : 'staan'} niet meer in de catalogus van de provincie en ${checked.gone.length === 1 ? 'is' : 'zijn'} weggelaten.`
    );
  }
  if (checked.capped.length > 0) {
    notes.push(
      `Afgetopt op het maximum van de provincie per aanvraag: ${checked.capped
        .map((line) => `"${line.name}" op ${line.max}`)
        .join(', ')}.`
    );
  }
  return notes.join(' ');
}

// ---------------------------------------------------------------------------
// Een sjabloon toepassen op "Jouw aanvraag"
// ---------------------------------------------------------------------------

/** Een sjabloon zoals het aanvraagformulier het krijgt (`RequestTemplate`). */
export type TemplateToApply = {
  name: string;
  lines: ReadonlyArray<{ itemId: string; name: string; quantity: number }>;
  depotLines: ReadonlyArray<{ provincieItemId: string; name: string; quantity: number; missing: boolean }>;
};

/** Wat er in "Jouw aanvraag" staat: aantal per item uit de loods en per artikel uit het depot. */
export type TemplateCart = {
  quantities: Record<string, number>;
  depotQuantities: Record<string, number>;
};

export type TemplateApplyContext = {
  /** De voorraad per item in de catalogus van de loods; een item dat er niet in staat, wordt overgeslagen. */
  loodsStock: ReadonlyMap<string, number>;
  /** Het maximum per artikel in het depot (`null` = geen); een artikel dat er niet in staat, is verdwenen. */
  depotMax: ReadonlyMap<string, number | null>;
  /** Mag deze aanvrager uit het depot? Niet wie extern aanvraagt (D14). */
  depotAllowed: boolean;
};

export type AppliedLine = { name: string; quantity: number };

/** Wat een toegepast sjabloon deed: om het te zeggen, en om het weer weg te halen (M4). */
export type AppliedTemplate = {
  name: string;
  /** Wat er effectief bijkwam, per item en per artikel. */
  added: Record<string, number>;
  depotAdded: Record<string, number>;
  /** Hetzelfde op naam, in de volgorde van het sjabloon, voor de melding. */
  addedLines: AppliedLine[];
  addedDepotLines: AppliedLine[];
  /** Niet toegevoegd omdat het niet meer in de catalogus staat (van de loods of van de provincie). */
  skipped: Array<{ name: string; source: 'loods' | 'depot' }>;
  /** Minder toegevoegd dan het sjabloon vroeg: de voorraad van de loods of het maximum van de provincie. */
  capped: Array<{ name: string; max: number; source: 'loods' | 'depot' }>;
  /** Depotlijnen die wegvielen omdat deze aanvrager niet uit het depot mag. */
  depotLeftOut: string[];
};

/**
 * Een sjabloon optellen bij wat er al in de aanvraag staat (niet vervangen:
 * wie eerst iets koos en dan een sjabloon neemt, is dat anders kwijt).
 *
 * - De loods: afgetopt op de voorraad, zoals altijd; een item dat niet meer in
 *   de catalogus staat, wordt overgeslagen.
 * - Het depot: in de groep "Uit het depot (provincie)", afgetopt op het
 *   maximum per aanvraag van de provincie; een artikel dat verdween of dat we
 *   niet kennen, wordt overgeslagen; wie extern aanvraagt, krijgt geen enkele
 *   depotlijn (D14).
 *
 * `added` en `depotAdded` zijn wat er echt bijkwam; `undoAppliedTemplate` haalt
 * precies dat weer weg en niets anders.
 */
export function applyTemplateToCart(
  template: TemplateToApply,
  cart: TemplateCart,
  context: TemplateApplyContext
): { cart: TemplateCart; applied: AppliedTemplate } {
  const quantities = { ...cart.quantities };
  const depotQuantities = { ...cart.depotQuantities };
  const applied: AppliedTemplate = {
    name: template.name,
    added: {},
    depotAdded: {},
    addedLines: [],
    addedDepotLines: [],
    skipped: [],
    capped: [],
    depotLeftOut: [],
  };

  for (const line of template.lines) {
    const stock = context.loodsStock.get(line.itemId);
    if (stock === undefined) {
      applied.skipped.push({ name: line.name, source: 'loods' });
      continue;
    }
    const before = quantities[line.itemId] ?? 0;
    const after = Math.min(stock, before + line.quantity);
    if (after < before + line.quantity) applied.capped.push({ name: line.name, max: stock, source: 'loods' });
    if (after > before) {
      quantities[line.itemId] = after;
      applied.added[line.itemId] = (applied.added[line.itemId] ?? 0) + (after - before);
      applied.addedLines.push({ name: line.name, quantity: after - before });
    }
  }

  for (const line of template.depotLines) {
    if (!context.depotAllowed) {
      applied.depotLeftOut.push(line.name);
      continue;
    }
    const known = context.depotMax.has(line.provincieItemId);
    if (line.missing || !known) {
      applied.skipped.push({ name: line.name, source: 'depot' });
      continue;
    }
    const max = context.depotMax.get(line.provincieItemId) ?? null;
    const before = depotQuantities[line.provincieItemId] ?? 0;
    const after = max === null ? before + line.quantity : Math.min(max, before + line.quantity);
    if (max !== null && after < before + line.quantity) {
      applied.capped.push({ name: line.name, max, source: 'depot' });
    }
    if (after > before) {
      depotQuantities[line.provincieItemId] = after;
      applied.depotAdded[line.provincieItemId] = (applied.depotAdded[line.provincieItemId] ?? 0) + (after - before);
      applied.addedDepotLines.push({ name: line.name, quantity: after - before });
    }
  }

  return { cart: { quantities, depotQuantities }, applied };
}

/** Het laatst toegepaste sjabloon weer weghalen (M4): enkel wat het toevoegde, in beide groepen. */
export function undoAppliedTemplate(
  cart: TemplateCart,
  applied: Pick<AppliedTemplate, 'added' | 'depotAdded'>
): TemplateCart {
  const subtract = (current: Record<string, number>, added: Record<string, number>) => {
    const next = { ...current };
    for (const [id, quantity] of Object.entries(added)) {
      const left = (next[id] ?? 0) - quantity;
      if (left > 0) next[id] = left;
      else delete next[id];
    }
    return next;
  };
  return {
    quantities: subtract(cart.quantities, applied.added),
    depotQuantities: subtract(cart.depotQuantities, applied.depotAdded),
  };
}
