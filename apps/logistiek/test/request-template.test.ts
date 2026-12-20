import { describe, expect, it } from 'vitest';
import {
  applyTemplateToCart,
  checkTemplateDepotLines,
  depotMaxOf,
  mergeTemplateLines,
  parseTemplateLinesJson,
  quotedList,
  templateDepotNotes,
  undoAppliedTemplate,
  type TemplateApplyContext,
  type TemplateDepotArticle,
  type TemplateToApply,
} from '../lib/request-template';
import { catalogCopy } from '../app/materiaal/catalog-copy';

/**
 * Sjablonen met materiaal uit de loods en uit het depot van de provincie (D15):
 * samenvoegen, nakijken, toepassen op "Jouw aanvraag" en weer weghalen (M4).
 */

describe('lijnen voor een sjabloon', () => {
  it('telt dubbele lijnen op en laat lege en onzinnige weg', () => {
    expect(
      mergeTemplateLines([
        { id: 'a', quantity: 2 },
        { id: 'b', quantity: 1 },
        { id: 'a', quantity: 3 },
        { id: '', quantity: 4 },
        { id: 'c', quantity: 0 },
        { id: 'd', quantity: -1 },
        { id: 'e', quantity: 1.5 },
        { id: 42, quantity: 1 },
      ])
    ).toEqual([
      { id: 'a', quantity: 5 },
      { id: 'b', quantity: 1 },
    ]);
  });

  it('leest de JSON van de editor, met de id onder de gegeven sleutel', () => {
    expect(
      parseTemplateLinesJson(
        JSON.stringify([
          { provincieItemId: 'p1', quantity: 2 },
          { provincieItemId: 'p1', quantity: '1' },
          { itemId: 'verkeerde-sleutel', quantity: 1 },
        ]),
        'provincieItemId'
      )
    ).toEqual([{ id: 'p1', quantity: 3 }]);
    expect(parseTemplateLinesJson('geen json', 'itemId')).toEqual([]);
    expect(parseTemplateLinesJson('{"itemId":"a"}', 'itemId')).toEqual([]);
    expect(parseTemplateLinesJson(null, 'itemId')).toEqual([]);
  });

  it('0 of niets is bij de provincie geen maximum', () => {
    expect(depotMaxOf(0)).toBeNull();
    expect(depotMaxOf(null)).toBeNull();
    expect(depotMaxOf(3)).toBe(3);
  });
});

describe('depotlijnen nakijken voor ze in een sjabloon gaan', () => {
  const articles = new Map<string, TemplateDepotArticle>([
    ['tent', { id: 'tent', name: 'Partytent', maxPerCustomer: 3, missing: false }],
    ['podium', { id: 'podium', name: 'Podium', maxPerCustomer: null, missing: false }],
    ['weg', { id: 'weg', name: 'Oude tent', maxPerCustomer: 2, missing: true }],
  ]);

  it('topt af op het maximum, laat zonder maximum staan, en noemt wat verdween of onbekend is', () => {
    const checked = checkTemplateDepotLines(
      [
        { id: 'tent', quantity: 2 },
        { id: 'tent', quantity: 3 },
        { id: 'podium', quantity: 40 },
        { id: 'weg', quantity: 1 },
        { id: 'bestaat-niet', quantity: 1 },
      ],
      articles
    );
    expect(checked.lines).toEqual([
      { provincieItemId: 'tent', quantity: 3 },
      { provincieItemId: 'podium', quantity: 40 },
    ]);
    expect(checked.capped).toEqual([{ name: 'Partytent', max: 3 }]);
    expect(checked.gone).toEqual(['Oude tent', 'bestaat-niet']);
  });

  it('zegt in de melding van het beheer wat weggelaten en afgetopt is', () => {
    expect(templateDepotNotes({ gone: [], capped: [] })).toBe('');
    expect(templateDepotNotes({ gone: ['Oude tent'], capped: [{ name: 'Partytent', max: 3 }] })).toBe(
      '"Oude tent" staat niet meer in de catalogus van de provincie en is weggelaten. Afgetopt op het maximum van de provincie per aanvraag: "Partytent" op 3.'
    );
    expect(templateDepotNotes({ gone: ['A', 'B'], capped: [] })).toBe(
      '"A" en "B" staan niet meer in de catalogus van de provincie en zijn weggelaten.'
    );
  });

  it('een lijst van namen leest als een zin', () => {
    expect(quotedList([])).toBe('');
    expect(quotedList(['a'])).toBe('"a"');
    expect(quotedList(['a', 'b', 'c'])).toBe('"a", "b" en "c"');
    expect(quotedList(['a', 'b'], 'and')).toBe('"a" and "b"');
  });
});

describe('een sjabloon toepassen op "Jouw aanvraag"', () => {
  const template: TemplateToApply = {
    name: 'Cantus',
    lines: [
      { itemId: 'statafel', name: 'Statafel', quantity: 4 },
      { itemId: 'tap', name: 'Tap', quantity: 3 },
      { itemId: 'gearchiveerd', name: 'Oude frigo', quantity: 1 },
    ],
    depotLines: [
      { provincieItemId: 'tent', name: 'Partytent', quantity: 2, missing: false },
      { provincieItemId: 'podium', name: 'Podium', quantity: 6, missing: false },
      { provincieItemId: 'weg', name: 'Oude tent', quantity: 1, missing: true },
      { provincieItemId: 'onbekend', name: 'Geluidsset', quantity: 1, missing: false },
    ],
  };
  const context: TemplateApplyContext = {
    loodsStock: new Map([
      ['statafel', 20],
      ['tap', 2],
    ]),
    depotMax: new Map<string, number | null>([
      ['tent', 3],
      ['podium', null],
    ]),
    depotAllowed: true,
  };

  it('telt op bij wat er al staat, in de juiste groep, afgetopt en met wat er overgeslagen is', () => {
    const { cart, applied } = applyTemplateToCart(
      template,
      { quantities: { statafel: 1, kabel: 2 }, depotQuantities: { tent: 2 } },
      context
    );
    expect(cart.quantities).toEqual({ statafel: 5, tap: 2, kabel: 2 });
    // De tent stond er al twee keer; het maximum is drie.
    expect(cart.depotQuantities).toEqual({ tent: 3, podium: 6 });
    expect(applied.added).toEqual({ statafel: 4, tap: 2 });
    expect(applied.depotAdded).toEqual({ tent: 1, podium: 6 });
    expect(applied.addedLines).toEqual([
      { name: 'Statafel', quantity: 4 },
      { name: 'Tap', quantity: 2 },
    ]);
    expect(applied.addedDepotLines).toEqual([
      { name: 'Partytent', quantity: 1 },
      { name: 'Podium', quantity: 6 },
    ]);
    expect(applied.skipped).toEqual([
      { name: 'Oude frigo', source: 'loods' },
      { name: 'Oude tent', source: 'depot' },
      { name: 'Geluidsset', source: 'depot' },
    ]);
    expect(applied.capped).toEqual([
      { name: 'Tap', max: 2, source: 'loods' },
      { name: 'Partytent', max: 3, source: 'depot' },
    ]);
    expect(applied.depotLeftOut).toEqual([]);
  });

  it('een artikel dat al op zijn maximum staat, komt niet bij en heet afgetopt', () => {
    const { cart, applied } = applyTemplateToCart(
      { name: 'Tent', lines: [], depotLines: [template.depotLines[0]] },
      { quantities: {}, depotQuantities: { tent: 3 } },
      context
    );
    expect(cart.depotQuantities).toEqual({ tent: 3 });
    expect(applied.depotAdded).toEqual({});
    expect(applied.addedDepotLines).toEqual([]);
    expect(applied.capped).toEqual([{ name: 'Partytent', max: 3, source: 'depot' }]);
  });

  it('wie extern aanvraagt, krijgt geen enkele depotlijn, wel de loods', () => {
    const { cart, applied } = applyTemplateToCart(
      template,
      { quantities: {}, depotQuantities: {} },
      { ...context, depotAllowed: false }
    );
    expect(cart.depotQuantities).toEqual({});
    expect(cart.quantities).toEqual({ statafel: 4, tap: 2 });
    expect(applied.depotLeftOut).toEqual(['Partytent', 'Podium', 'Oude tent', 'Geluidsset']);
    expect(applied.skipped.filter((row) => row.source === 'depot')).toEqual([]);
  });

  it('"Toch niet" haalt enkel weg wat het sjabloon toevoegde, ook in het depot', () => {
    const before = { quantities: { statafel: 1, kabel: 2 }, depotQuantities: { tent: 2, ander: 1 } };
    const { cart, applied } = applyTemplateToCart(template, before, context);
    // Intussen zet het lid er zelf nog een tent en een statafel bij.
    const edited = {
      quantities: { ...cart.quantities, statafel: cart.quantities.statafel + 1 },
      depotQuantities: { ...cart.depotQuantities },
    };
    expect(undoAppliedTemplate(edited, applied)).toEqual({
      quantities: { statafel: 2, kabel: 2 },
      depotQuantities: { tent: 2, ander: 1 },
    });
    expect(undoAppliedTemplate(cart, applied)).toEqual(before);
  });

  it('de melding zegt wat niet bijkwam en waarom, in beide talen', () => {
    const nl = catalogCopy.nl;
    const en = catalogCopy.en;
    expect(nl.templateSkippedDepot(['Oude tent'])).toBe(
      'Niet toegevoegd: "Oude tent". Het staat niet meer in de catalogus van de provincie.'
    );
    expect(en.templateSkippedDepot(['A', 'B'])).toBe(
      'Not added: "A" and "B". They are no longer in the province catalogue.'
    );
    expect(nl.templateCappedDepot([{ name: 'Partytent', max: 3 }])).toBe(
      'Afgetopt op het maximum van de provincie per aanvraag: "Partytent" op 3.'
    );
    expect(nl.templateDepotLeftOut(2)).toBe(
      '2 artikels uit het depot niet toegevoegd: het depot is enkel voor posten, werkgroepen en jaarwerkingen.'
    );
    expect(en.templateAdded('Cantus', 12)).toBe('Cantus was added. Your request now contains 12 items.');
  });
});
