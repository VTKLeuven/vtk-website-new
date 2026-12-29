import { describe, expect, it } from 'vitest';
import { parseOwner, parseSubmitted, submittedParam } from '../lib/owner';
import { beheerRequestHref } from '../lib/request-href';
import { theokotDrawingKey } from '../components/theokot-drawing';

describe('van wie het materiaal is', () => {
  it('alles wat niet het Theokot is, is van Logistiek', () => {
    expect(parseOwner('THEOKOT')).toBe('THEOKOT');
    expect(parseOwner('theokot')).toBe('LOGISTIEK');
    expect(parseOwner(null)).toBe('LOGISTIEK');
  });

  it('zegt na het indienen bij wie de aanvraag terechtkwam', () => {
    expect(submittedParam(['LOGISTIEK'])).toBe('1');
    expect(submittedParam(['THEOKOT'])).toBe('theokot');
    expect(submittedParam(['LOGISTIEK', 'THEOKOT'])).toBe('beide');
    // Een oude pagina of een flesserke-aanvraag stuurt geen eigenaars mee.
    expect(submittedParam(undefined)).toBe('1');
    expect(parseSubmitted('beide')).toBe('beide');
    expect(parseSubmitted('iets')).toBeNull();
    expect(parseSubmitted(undefined)).toBeNull();
  });

  it('opent een aanvraag bij het Theokot onder Theokot', () => {
    const row = { id: 'a', lines: 1, flesserkeLines: 0 };
    expect(beheerRequestHref({ ...row, owner: 'THEOKOT' })).toBe('/beheer/theokot/aanvragen/a');
    expect(beheerRequestHref({ ...row, owner: 'LOGISTIEK' })).toBe('/beheer/aanvragen/a');
  });
});

describe('de tekening bij een item van het Theokot', () => {
  it('kiest op de naam, dan op de categorie, en anders een doos', () => {
    expect(theokotDrawingKey('Wijnglazen', 'Glazen')).toBe('wine');
    expect(theokotDrawingKey('Switch-controllers (bakjes)', 'Tv en consoles')).toBe('controller');
    expect(theokotDrawingKey("Jeu d'échecs", 'Gezelschapsspellen')).toBe('chess');
    expect(theokotDrawingKey('Onbekend spel', null)).toBe('dice');
    expect(theokotDrawingKey('Iets nieuws', 'Gezelschapsspellen')).toBe('dice');
    expect(theokotDrawingKey('Iets nieuws', null)).toBe('box');
  });
});
