import { describe, expect, it } from 'vitest';
import {
  bulkMessage,
  bulkTargets,
  carryFlesserkeChecks,
  checkProgress,
  decidedLineGoes,
  effectiveChecks,
  flesserkeLineGoes,
  groupByEvent,
  isComplete,
  lineCheckUpdate,
  logikotWeek,
  orderDays,
  sumProgress,
  tickRefusal,
  type WeekReservationBase,
} from '@/lib/logikot';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const at = (value: string) => new Date(value);

const none = { preparedAt: null, preparedBy: null, takenAt: null, takenBy: null };
const approved = { status: 'APPROVED', pickedUpAt: null, pickedUpBy: null };
const pickedUp = { status: 'PICKED_UP', pickedUpAt: at('2026-12-21T13:00:00Z'), pickedUpBy: 'Alice' };

describe('effectiveChecks', () => {
  it('een lijn zonder vinkjes op een goedgekeurde aanvraag is niet klaar en niet mee', () => {
    const checks = effectiveChecks(none, approved);
    expect(checks.klaar.done).toBe(false);
    expect(checks.mee.done).toBe(false);
  });

  it('een opgeslagen vinkje houdt wie en wanneer', () => {
    const checks = effectiveChecks(
      { preparedAt: at('2026-12-21T09:00:00Z'), preparedBy: 'Bob', takenAt: null, takenBy: null },
      approved
    );
    expect(checks.klaar).toEqual({ done: true, at: at('2026-12-21T09:00:00Z'), by: 'Bob', derived: false });
    expect(checks.mee.done).toBe(false);
  });

  it('een afgehaalde aanvraag van voor Logikot toont alles als mee en klaar, afgeleid uit de afhaling', () => {
    const checks = effectiveChecks(none, pickedUp);
    expect(checks.mee).toEqual({ done: true, at: pickedUp.pickedUpAt, by: 'Alice', derived: true });
    expect(checks.klaar).toMatchObject({ done: true, by: 'Alice', derived: true });
  });

  it('ook een teruggebrachte aanvraag ging mee', () => {
    expect(effectiveChecks(none, { ...pickedUp, status: 'RETURNED' }).mee.done).toBe(true);
  });

  it('een aangetikt Mee op een afgehaalde aanvraag houdt zijn eigen tijdstip', () => {
    const takenAt = at('2026-12-21T12:58:00Z');
    const checks = effectiveChecks({ ...none, takenAt, takenBy: 'Carol' }, pickedUp);
    expect(checks.mee).toEqual({ done: true, at: takenAt, by: 'Carol', derived: false });
  });
});

describe('voortgang', () => {
  it('telt klaar en mee over alle soorten samen', () => {
    const progress = checkProgress([
      { klaar: { done: true }, mee: { done: true } },
      { klaar: { done: true }, mee: { done: false } },
      { klaar: { done: false }, mee: { done: false } },
    ]);
    expect(progress).toEqual({ klaar: { done: 2, total: 3 }, mee: { done: 1, total: 3 } });
    expect(isComplete(progress.klaar)).toBe(false);
    expect(isComplete({ done: 0, total: 0 })).toBe(false);
    expect(sumProgress([progress, progress]).mee).toEqual({ done: 2, total: 6 });
  });

  it('een niet toegekende lijn gaat niet mee, ook bij flesserke (M26)', () => {
    expect(decidedLineGoes({ lineStatus: 'REJECTED' })).toBe(false);
    expect(decidedLineGoes({ lineStatus: 'APPROVED' })).toBe(true);
    expect(flesserkeLineGoes({ lineStatus: 'APPROVED' })).toBe(true);
    expect(flesserkeLineGoes({ lineStatus: 'REQUESTED' })).toBe(true);
    expect(flesserkeLineGoes({ lineStatus: 'REJECTED' })).toBe(false);
  });
});

describe('aantikken', () => {
  it('enkel bij een goedgekeurde aanvraag; na het afhalen ligt Mee vast, Klaar niet', () => {
    expect(tickRefusal('APPROVED', 'mee')).toBeNull();
    expect(tickRefusal('APPROVED', 'klaar')).toBeNull();
    expect(tickRefusal('REQUESTED', 'klaar')).toBe('NOT_DECIDED');
    expect(tickRefusal('REJECTED', 'mee')).toBe('NOT_DECIDED');
    expect(tickRefusal('CANCELLED', 'mee')).toBe('NOT_DECIDED');
    expect(tickRefusal('PICKED_UP', 'mee')).toBe('PICKED_UP');
    expect(tickRefusal('PICKED_UP', 'klaar')).toBeNull();
    expect(tickRefusal('RETURNED', 'klaar')).toBe('RETURNED');
  });

  const now = at('2026-12-21T10:00:00Z');
  const earlier = at('2026-12-21T08:00:00Z');

  it('Mee aantikken zet ook Klaar, maar laat een bestaand Klaar staan', () => {
    expect(lineCheckUpdate({ preparedAt: null, takenAt: null }, 'mee', true, 'u1', now)).toEqual({
      takenAt: now,
      takenById: 'u1',
      preparedAt: now,
      preparedById: 'u1',
    });
    expect(lineCheckUpdate({ preparedAt: earlier, takenAt: null }, 'mee', true, 'u1', now)).toEqual({
      takenAt: now,
      takenById: 'u1',
    });
  });

  it('Klaar weghalen haalt ook Mee weg; Mee weghalen laat Klaar staan', () => {
    expect(lineCheckUpdate({ preparedAt: earlier, takenAt: earlier }, 'klaar', false, 'u1', now)).toEqual({
      preparedAt: null,
      preparedById: null,
      takenAt: null,
      takenById: null,
    });
    expect(lineCheckUpdate({ preparedAt: earlier, takenAt: earlier }, 'mee', false, 'u1', now)).toEqual({
      takenAt: null,
      takenById: null,
    });
  });

  it('wat al aangetikt is, houdt zijn tijdstip (de eerste wint)', () => {
    expect(lineCheckUpdate({ preparedAt: earlier, takenAt: null }, 'klaar', true, 'u2', now)).toEqual({});
    expect(lineCheckUpdate({ preparedAt: earlier, takenAt: earlier }, 'mee', true, 'u2', now)).toEqual({});
  });

  it('alles aantikken raakt enkel wat meegaat en nog niet aangetikt is', () => {
    const lines = [
      { id: 'a', preparedAt: null, takenAt: null, goes: true },
      { id: 'b', preparedAt: earlier, takenAt: null, goes: true },
      { id: 'c', preparedAt: null, takenAt: null, goes: false },
      { id: 'd', preparedAt: earlier, takenAt: earlier, goes: true },
    ];
    expect(bulkTargets(lines, 'klaar', true).map((l) => l.id)).toEqual(['a']);
    expect(bulkTargets(lines, 'mee', true).map((l) => l.id)).toEqual(['a', 'b']);
    expect(bulkTargets(lines, 'klaar', false).map((l) => l.id)).toEqual(['b', 'd']);
    expect(bulkTargets(lines, 'mee', false).map((l) => l.id)).toEqual(['d']);
  });

  it('de melding na "Alles" is dezelfde als die van "Alles klaargezet" op de aanvraag', () => {
    expect(bulkMessage('klaar', true, 1)).toBe('Alles klaargezet (1 lijn).');
    expect(bulkMessage('klaar', true, 0)).toBe('Alles stond al klaar.');
    expect(bulkMessage('mee', true, 3)).toBe('Alles mee (3 lijnen).');
    expect(bulkMessage('mee', false, 2)).toBe('Mee weggehaald bij 2 lijnen.');
  });
});

describe('de week per dag en per evenement', () => {
  const monday = day('2026-12-21');
  const feest = { id: 'ev-feest', name: 'Kerstfeest', location: 'Thomas' };
  const r = (
    id: string,
    pickup: string,
    part: string | null,
    event: typeof feest | null,
    eventName = event?.name ?? id
  ): WeekReservationBase => ({
    id,
    pickupDate: day(pickup),
    pickupPart: part,
    eventName,
    eventId: event?.id ?? null,
    event,
    eventLocation: null,
  });

  it('zet een aanvraag onder de juiste dag en groepeert per evenement', () => {
    const days = logikotWeek(
      monday,
      [
        r('tafels', '2026-12-22', 'NAMIDDAG', feest),
        r('cantus', '2026-12-22', null, null, 'Cantus zonder evenement'),
        r('drank', '2026-12-22', 'VOORMIDDAG', feest),
        r('later', '2026-12-26', null, null),
      ],
      at('2026-12-22T10:00:00Z')
    );
    expect(days).toHaveLength(7);
    expect(days.map((d) => d.key)).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
    ]);
    const tuesday = days[1];
    expect(tuesday.isToday).toBe(true);
    expect(days[0].isPast).toBe(true);
    // Zonder dagdeel eerst (die kan de hele dag), dan op dagdeel.
    expect(tuesday.groups.map((group) => group.name)).toEqual(['Cantus zonder evenement', 'Kerstfeest']);
    expect(tuesday.groups[1].reservations.map((res) => res.id)).toEqual(['drank', 'tafels']);
    expect(tuesday.groups[0].key).toBe('aanvraag:cantus');
    expect(days[5].groups).toHaveLength(1);
  });

  it('twee aanvragen zonder evenement met dezelfde naam blijven elk apart', () => {
    const groups = groupByEvent([r('a', '2026-12-22', null, null, 'Fuif'), r('b', '2026-12-22', null, null, 'Fuif')]);
    expect(groups).toHaveLength(2);
  });

  it('in de week van vandaag staat vandaag eerst en de voorbije dagen apart', () => {
    const days = logikotWeek(monday, [], at('2026-12-23T10:00:00Z'));
    const { current, past } = orderDays(days);
    expect(current[0].key).toBe('2026-12-23');
    expect(past.map((d) => d.key)).toEqual(['2026-12-21', '2026-12-22']);
  });

  it('een andere week staat gewoon van maandag tot zondag', () => {
    const days = logikotWeek(monday, [], at('2027-01-05T10:00:00Z'));
    const { current, past } = orderDays(days);
    expect(current.map((d) => d.key)[0]).toBe('2026-12-21');
    expect(past).toEqual([]);
  });

  it('vandaag volgt de Brusselse klok, ook net na middernacht', () => {
    // 23:30 UTC op maandag is dinsdag 00:30 in Brussel.
    const days = logikotWeek(monday, [], at('2026-12-21T23:30:00Z'));
    expect(days.find((d) => d.isToday)?.key).toBe('2026-12-22');
  });
});

describe('carryFlesserkeChecks', () => {
  const at = new Date('2026-12-21T09:00:00Z');
  const ticked = { preparedAt: at, preparedById: 'u1', takenAt: at, takenById: 'u2' };
  const empty = { preparedAt: null, preparedById: null, takenAt: null, takenById: null };

  it('houdt Klaar en Mee bij een product met hetzelfde aantal, en wist ze bij een ander aantal of een nieuw product', () => {
    const before = [
      { flesserkeItemId: 'cola', quantity: 6, ...ticked },
      { flesserkeItemId: 'cava', quantity: 4, ...ticked },
    ];
    const after = [
      { flesserkeItemId: 'cola', quantity: 6, itemName: 'Cola' },
      { flesserkeItemId: 'cava', quantity: 2, itemName: 'Cava' },
      { flesserkeItemId: 'chips', quantity: 3, itemName: 'Chips' },
    ];
    expect(carryFlesserkeChecks(before, after)).toEqual([
      { flesserkeItemId: 'cola', quantity: 6, itemName: 'Cola', ...ticked },
      { flesserkeItemId: 'cava', quantity: 2, itemName: 'Cava', ...empty },
      { flesserkeItemId: 'chips', quantity: 3, itemName: 'Chips', ...empty },
    ]);
  });
});
