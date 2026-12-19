import { describe, expect, it } from 'vitest';
import { needsPreparing, prepareProgress, preparable } from '@/lib/prepare-progress';

// M8: overzicht klaargezet per aanvraag.
const at = new Date('2026-12-19T10:00:00Z');
const line = (lineStatus: 'REQUESTED' | 'APPROVED' | 'REJECTED', prepared: boolean) => ({
  lineStatus,
  preparedAt: prepared ? at : null,
});
const today = new Date('2026-12-19T00:00:00Z');
const day = (offset: number) => new Date(today.getTime() + offset * 24 * 60 * 60 * 1000);

describe('prepareProgress', () => {
  it('telt enkel wat meegaat, een niet toegekende lijn niet', () => {
    expect(prepareProgress([line('APPROVED', true), line('APPROVED', false), line('REJECTED', false)])).toEqual({
      done: 1,
      total: 2,
      complete: false,
    });
  });

  it('is pas compleet wanneer alles wat meegaat klaar staat', () => {
    expect(prepareProgress([line('APPROVED', true), line('REJECTED', false)]).complete).toBe(true);
  });

  it('een aanvraag zonder materiaal is nooit compleet', () => {
    expect(prepareProgress([])).toEqual({ done: 0, total: 0, complete: false });
  });
});

describe('preparable en needsPreparing', () => {
  it('enkel een goedgekeurde aanvraag met materiaal', () => {
    expect(preparable({ status: 'APPROVED', lines: [line('APPROVED', false)] })).toBe(true);
    expect(preparable({ status: 'REQUESTED', lines: [line('REQUESTED', false)] })).toBe(false);
    expect(preparable({ status: 'PICKED_UP', lines: [line('APPROVED', false)] })).toBe(false);
    expect(preparable({ status: 'APPROVED', lines: [] })).toBe(false);
  });

  it('nog klaar te zetten: binnen de week, of al voorbij en nog niet afgehaald', () => {
    const lines = [line('APPROVED', false)];
    expect(needsPreparing({ status: 'APPROVED', pickupDate: day(3), lines }, today)).toBe(true);
    expect(needsPreparing({ status: 'APPROVED', pickupDate: day(7), lines }, today)).toBe(true);
    expect(needsPreparing({ status: 'APPROVED', pickupDate: day(8), lines }, today)).toBe(false);
    expect(needsPreparing({ status: 'APPROVED', pickupDate: day(-1), lines }, today)).toBe(true);
  });

  it('niet meer wanneer alles klaar staat', () => {
    expect(needsPreparing({ status: 'APPROVED', pickupDate: day(1), lines: [line('APPROVED', true)] }, today)).toBe(
      false
    );
  });
});
