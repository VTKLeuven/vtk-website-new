import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canEditNote,
  canRemoveNote,
  noteItemOptions,
  noteVisibleTo,
  parseNoteInput,
  toNoteView,
} from '@/lib/reservation-notes';
import { hasTranslation } from '@/lib/action-translations';

// M18: opmerkingen bij een aanvraag.
const ITEMS = [
  { itemId: 'box', itemName: 'Bierbak' },
  { itemId: 'tap', itemName: 'Tapinstallatie' },
];

describe('wie leest een opmerking', () => {
  it('het team leest alles, de aanvrager enkel wat voor hem is', () => {
    expect(noteVisibleTo('TEAM', 'team')).toBe(true);
    expect(noteVisibleTo('AANVRAGER', 'team')).toBe(true);
    expect(noteVisibleTo('TEAM', 'requester')).toBe(false);
    expect(noteVisibleTo('AANVRAGER', 'requester')).toBe(true);
  });
});

describe('wie past aan en wie haalt weg', () => {
  it('enkel de auteur past aan, ook niet het team', () => {
    expect(canEditNote({ authorId: 'a' }, 'a')).toBe(true);
    expect(canEditNote({ authorId: 'a' }, 'b')).toBe(false);
    expect(canEditNote({ authorId: null }, 'a')).toBe(false);
  });

  it('het team haalt ook een opmerking van een ander weg, een lid enkel de zijne', () => {
    expect(canRemoveNote({ authorId: 'a' }, 'b', true)).toBe(true);
    expect(canRemoveNote({ authorId: null }, 'b', true)).toBe(true);
    expect(canRemoveNote({ authorId: 'a' }, 'b', false)).toBe(false);
    expect(canRemoveNote({ authorId: 'b' }, 'b', false)).toBe(true);
  });
});

describe('parseNoteInput', () => {
  it('weigert een lege opmerking met een melding, zonder te gooien', () => {
    expect(parseNoteInput({ text: '   ' }, { asTeam: true, items: ITEMS })).toEqual({
      ok: false,
      error: 'Schrijf iets in de opmerking.',
    });
  });

  it('het team moet een zichtbaarheid kiezen', () => {
    expect(parseNoteInput({ text: 'x', visibility: 'IEDEREEN' }, { asTeam: true, items: ITEMS }).ok).toBe(false);
    const parsed = parseNoteInput({ text: ' kapot ', visibility: 'TEAM' }, { asTeam: true, items: ITEMS });
    expect(parsed).toEqual({ ok: true, text: 'kapot', visibility: 'TEAM', itemId: null, itemName: null });
  });

  it('een aanvrager schrijft altijd voor zichzelf mee, wat het formulier ook stuurt', () => {
    const parsed = parseNoteInput({ text: 'x', visibility: 'TEAM' }, { asTeam: false, items: ITEMS });
    expect(parsed.ok && parsed.visibility).toBe('AANVRAGER');
  });

  it('hangt de opmerking aan een item van de aanvraag, met de naam erbij', () => {
    const parsed = parseNoteInput({ text: 'x', visibility: 'TEAM', itemId: 'box' }, { asTeam: true, items: ITEMS });
    expect(parsed.ok && [parsed.itemId, parsed.itemName]).toEqual(['box', 'Bierbak']);
  });

  it('weigert een item dat niet op de aanvraag staat', () => {
    const parsed = parseNoteInput({ text: 'x', visibility: 'TEAM', itemId: 'ander' }, { asTeam: true, items: ITEMS });
    expect(parsed).toEqual({ ok: false, error: 'Dat item staat niet (meer) op deze aanvraag.' });
  });

  it('kapt een lange opmerking af op 1000 tekens', () => {
    const parsed = parseNoteInput({ text: 'a'.repeat(1200), visibility: 'TEAM' }, { asTeam: true, items: [] });
    expect(parsed.ok && parsed.text.length).toBe(1000);
  });
});

describe('noteItemOptions', () => {
  it('neemt materiaal en flesserke, elk item één keer', () => {
    expect(
      noteItemOptions({
        lines: [
          { itemId: 'box', itemName: 'Bierbak' },
          { itemId: 'box', itemName: 'Bierbak' },
        ],
        flesserkeLines: [{ flesserkeItemId: 'cola', itemName: 'Cola' }],
      })
    ).toEqual([
      { itemId: 'box', itemName: 'Bierbak' },
      { itemId: 'cola', itemName: 'Cola' },
    ]);
  });
});

describe('toNoteView', () => {
  const base = {
    id: 'n1',
    text: 'x',
    visibility: 'TEAM' as const,
    itemName: null,
    authorId: 'a',
    author: { name: 'Alice' },
    createdAt: new Date('2026-12-19T10:00:00Z'),
    updatedAt: new Date('2026-12-19T10:00:00.200Z'),
  };

  it('stuurt geen auteur-id mee en zegt wat deze kijker mag', () => {
    const view = toNoteView(base, { userId: 'b', isTeam: true, createdLabel: 'vandaag' });
    expect(view).not.toHaveProperty('authorId');
    expect(view).toMatchObject({ mine: false, removable: true, edited: false, authorName: 'Alice' });
  });

  it('markeert een opmerking die later aangepast is', () => {
    const view = toNoteView(
      { ...base, updatedAt: new Date('2026-12-19T11:00:00Z') },
      { userId: 'a', isTeam: false, createdLabel: 'vandaag' }
    );
    expect(view).toMatchObject({ mine: true, removable: true, edited: true });
  });
});

describe('vertaling van de opmerkingen', () => {
  it('heeft voor elke vaste melding van de acties en de regels een Engelse zin', () => {
    const files = ['../app/actions/opmerkingen.ts', '../lib/reservation-notes.ts'];
    const found = new Set<string>();
    for (const file of files) {
      const source = readFileSync(path.resolve(__dirname, file), 'utf8');
      for (const match of source.matchAll(/\b(?:error|message)\s*:\s*\n?\s*'((?:[^'\\]|\\.)*)'/g)) {
        found.add(match[1].replace(/\\'/g, "'"));
      }
    }
    expect(found.size).toBeGreaterThan(5);
    expect([...found].filter((text) => !hasTranslation(text))).toEqual([]);
  });
});
