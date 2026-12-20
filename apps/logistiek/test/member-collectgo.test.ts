import { describe, expect, it } from 'vitest';
import {
  acceptsCollectGoNumber,
  collectGoNumberAuditNote,
  collectGoNumberIntent,
  collectGoNumberSavedMessage,
  COLLECTGO_NUMBER_ERRORS,
  mayPassCollectGoNumber,
  sameStoredNumber,
  type CollectGoNumberTarget,
} from '@/lib/member-collectgo';

/** Het Collect&Go-nummer achteraf doorgeven (M29): wie mag, en voor welke aanvragen. */

describe('acceptsCollectGoNumber', () => {
  it('neemt elke status behalve geannuleerd en afgewezen, ook na het afhalen', () => {
    for (const status of ['REQUESTED', 'APPROVED', 'PICKED_UP', 'RETURNED']) {
      expect(acceptsCollectGoNumber(status)).toBe(true);
    }
    expect(acceptsCollectGoNumber('CANCELLED')).toBe(false);
    expect(acceptsCollectGoNumber('REJECTED')).toBe(false);
  });
});

describe('mayPassCollectGoNumber', () => {
  const post = { id: 'post-sport', type: 'PRAESIDIUM' };
  const werkgroep = { id: 'wg-film', type: 'WERKGROEP' };
  const other = { id: 'post-cultuur', type: 'PRAESIDIUM' };

  const request = (overrides: Partial<CollectGoNumberTarget> = {}): CollectGoNumberTarget => ({
    userId: 'aanvrager',
    requesterType: 'INTERN',
    groupId: post.id,
    event: null,
    ...overrides,
  });

  it('laat de aanvrager zelf toe, ook een externe zonder groep', () => {
    expect(mayPassCollectGoNumber({ userId: 'aanvrager', groups: [] }, request({ requesterType: 'EXTERN', groupId: null }))).toBe(true);
  });

  it('laat een collega van dezelfde praesidiumpost toe, zoals de aanvraagpagina', () => {
    expect(mayPassCollectGoNumber({ userId: 'collega', groups: [post] }, request())).toBe(true);
  });

  it('weigert een andere post en een externe zonder evenement', () => {
    expect(mayPassCollectGoNumber({ userId: 'ander', groups: [other] }, request())).toBe(false);
    expect(mayPassCollectGoNumber({ userId: 'extern', groups: [] }, request())).toBe(false);
  });

  it('volgt de groep enkel bij een interne aanvraag van een praesidiumpost', () => {
    // Een werkgroepaanvraag bewaart geen groep; ook met een groep erop geeft
    // een werkgroep geen toegang langs de aanvraag zelf.
    expect(
      mayPassCollectGoNumber({ userId: 'wg-lid', groups: [werkgroep] }, request({ requesterType: 'WERKGROEP', groupId: werkgroep.id }))
    ).toBe(false);
    expect(
      mayPassCollectGoNumber({ userId: 'collega', groups: [post] }, request({ requesterType: 'EXTERN', groupId: post.id }))
    ).toBe(false);
  });

  it('laat toe wie het evenement mag openen: een groep van het evenement, ook een werkgroep, of wie het aanmaakte', () => {
    const onEvent = request({ groupId: other.id, event: { groupId: werkgroep.id, createdById: 'maker' } });
    expect(mayPassCollectGoNumber({ userId: 'wg-lid', groups: [werkgroep] }, onEvent)).toBe(true);
    expect(mayPassCollectGoNumber({ userId: 'maker', groups: [] }, onEvent)).toBe(true);
    expect(mayPassCollectGoNumber({ userId: 'ander', groups: [post] }, onEvent)).toBe(false);
  });

  it('een evenement zonder groep of maker geeft niemand toegang', () => {
    const orphan = request({ groupId: other.id, event: { groupId: null, createdById: null } });
    expect(mayPassCollectGoNumber({ userId: 'iemand', groups: [post] }, orphan)).toBe(false);
  });
});

describe('collectGoNumberIntent', () => {
  it('zegt wat de knop doet', () => {
    expect(collectGoNumberIntent(null, '')).toBe('unchanged');
    expect(collectGoNumberIntent(null, '  ')).toBe('unchanged');
    expect(collectGoNumberIntent(null, '40288042')).toBe('submit');
    expect(collectGoNumberIntent('40288042', '40288043')).toBe('change');
    expect(collectGoNumberIntent('40288042', '')).toBe('clear');
  });

  it('ziet hetzelfde nummer met spaties of voorloopnullen als ongewijzigd', () => {
    expect(collectGoNumberIntent('40288042', '40 288 042')).toBe('unchanged');
    expect(collectGoNumberIntent('40288042', '040288042')).toBe('unchanged');
  });

  it('laat een tikfout door naar de server, die ze weigert', () => {
    expect(collectGoNumberIntent('40288042', '4028804a')).toBe('change');
  });
});

describe('sameStoredNumber', () => {
  it('vergelijkt zonder voorloopnullen, en leeg met leeg', () => {
    expect(sameStoredNumber(null, null)).toBe(true);
    expect(sameStoredNumber('40288042', '040288042')).toBe(true);
    expect(sameStoredNumber('40288042', null)).toBe(false);
    expect(sameStoredNumber(null, '40288042')).toBe(false);
    expect(sameStoredNumber('40288042', '40288043')).toBe(false);
  });
});

describe('meldingen', () => {
  it('zegt wat er met de bestelmail gebeurde', () => {
    expect(collectGoNumberSavedMessage({ kind: 'SET', first: true, linked: 1, elsewhere: false }, 'nl')).toBe(
      'Collect&Go-nummer doorgegeven. De bestelmail is al binnen; de producten staan nu bij deze aanvraag.'
    );
    expect(collectGoNumberSavedMessage({ kind: 'SET', first: false, linked: 0, elsewhere: false }, 'nl')).toBe(
      'Collect&Go-nummer gewijzigd. De producten verschijnen zodra de bestelmail binnen is.'
    );
    expect(collectGoNumberSavedMessage({ kind: 'SET', first: true, linked: 0, elsewhere: true }, 'en')).toContain(
      'already linked to another request'
    );
    expect(collectGoNumberSavedMessage({ kind: 'CLEARED' }, 'en')).toBe(
      'Collect&Go number cleared. The products of that order are no longer with this request.'
    );
  });

  it('heeft elke foutmelding in beide talen', () => {
    expect(Object.keys(COLLECTGO_NUMBER_ERRORS.en).sort()).toEqual(Object.keys(COLLECTGO_NUMBER_ERRORS.nl).sort());
  });

  it('schrijft in de historiek wat er voor en na stond', () => {
    expect(collectGoNumberAuditNote(null, '40288042')).toBe('Collect&Go-ordernummer 40288042 doorgegeven');
    expect(collectGoNumberAuditNote('40288042', '40288043')).toBe(
      'Collect&Go-ordernummer gewijzigd van 40288042 naar 40288043'
    );
    expect(collectGoNumberAuditNote('40288042', null)).toBe('Collect&Go-ordernummer 40288042 gewist');
  });
});
