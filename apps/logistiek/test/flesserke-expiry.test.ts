import { describe, expect, it } from 'vitest';
import { expiresWithinMonth, expiryLimit } from '@/lib/flesserke-expiry';

describe('flesserke expiry threshold (M11)', () => {
  const now = new Date('2026-12-19T10:00:00.000Z');

  it('is one calendar month ahead', () => {
    expect(expiryLimit(now).toISOString()).toBe('2027-01-19T10:00:00.000Z');
  });

  it('clamps to the last day of a shorter month', () => {
    expect(expiryLimit(new Date('2027-01-31T08:00:00.000Z')).toISOString()).toBe('2027-02-28T08:00:00.000Z');
  });

  it('counts dates within the month and dates already past, not later ones or none', () => {
    expect(expiresWithinMonth(new Date('2027-01-10T00:00:00.000Z'), now)).toBe(true);
    expect(expiresWithinMonth(new Date('2026-11-01T00:00:00.000Z'), now)).toBe(true);
    expect(expiresWithinMonth(new Date('2027-01-20T00:00:00.000Z'), now)).toBe(false);
    expect(expiresWithinMonth(null, now)).toBe(false);
  });
});
