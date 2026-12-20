import { describe, expect, it } from 'vitest';
import {
  backfilledLineStatus,
  carryFlesserkeMemberEdit,
  carryFlesserkeTeamEdit,
  confirmNote,
  confirmOutcome,
  decisionProgress,
  holdsStock,
  memberFlesserkeLines,
} from '@/lib/flesserke-decision';
import { beheerRequestHref, flesserkeRequestHref, isFlesserkeOnly } from '@/lib/request-href';

type Status = 'REQUESTED' | 'APPROVED' | 'REJECTED';
const line = (itemName: string, quantity: number, lineStatus: Status, requestedQuantity: number | null = null) => ({
  itemName,
  quantity,
  requestedQuantity,
  lineStatus,
});

describe('decisionProgress', () => {
  it('counts approved, rejected and open lines', () => {
    expect(
      decisionProgress([line('Jupiler', 6, 'APPROVED'), line('Chips', 10, 'REJECTED'), line('Cola', 2, 'REQUESTED')])
    ).toEqual({ total: 3, approved: 1, rejected: 1, open: 1, decided: 2 });
  });
});

describe('confirmOutcome: what Bevestigen does with the request (M26)', () => {
  it('approves when at least one line goes along', () => {
    expect(confirmOutcome([line('Jupiler', 4, 'APPROVED', 6), line('Chips', 10, 'REJECTED')])).toEqual({
      kind: 'APPROVE',
      granted: 1,
      rejected: 1,
      openGranted: 0,
    });
  });

  it('lets open lines go along as they stand, like Goedkeuren does for material', () => {
    expect(confirmOutcome([line('Jupiler', 6, 'REQUESTED'), line('Cola', 2, 'APPROVED')])).toEqual({
      kind: 'APPROVE',
      granted: 2,
      rejected: 0,
      openGranted: 1,
    });
  });

  it('rejects when every line is rejected; an approval with nothing in it is no approval', () => {
    expect(confirmOutcome([line('Jupiler', 6, 'REJECTED'), line('Chips', 10, 'REJECTED')])).toEqual({ kind: 'REJECT' });
  });

  it('has nothing to confirm without lines', () => {
    expect(confirmOutcome([])).toEqual({ kind: 'EMPTY' });
  });
});

describe('confirmNote: the history line at Bevestigen', () => {
  it('names rejected lines and lowered amounts', () => {
    expect(
      confirmNote([line('Jupiler', 4, 'APPROVED', 6), line('Chips', 10, 'REJECTED'), line('Cola', 2, 'APPROVED')])
    ).toBe('1 van de 3 producten niet toegekend (Chips); Jupiler: 4 van 6');
  });

  it('says nothing when everything went as asked', () => {
    expect(confirmNote([line('Jupiler', 6, 'APPROVED', 6), line('Cola', 2, 'APPROVED')])).toBeNull();
  });
});

describe('holdsStock', () => {
  it('frees a rejected line, keeps an open or approved one', () => {
    expect(holdsStock({ lineStatus: 'REJECTED' })).toBe(false);
    expect(holdsStock({ lineStatus: 'REQUESTED' })).toBe(true);
    expect(holdsStock({ lineStatus: 'APPROVED' })).toBe(true);
  });
});

describe('memberFlesserkeLines: the member sees nothing until Bevestigen', () => {
  const lines = [line('Jupiler', 4, 'APPROVED', 6), line('Chips', 10, 'REJECTED'), line('Cola', 2, 'REQUESTED')];

  it('shows what was asked while the request is open', () => {
    const view = memberFlesserkeLines('REQUESTED', lines);
    expect(view.decided).toBe(false);
    expect(view.granted.map((l) => [l.itemName, l.shown])).toEqual([
      ['Jupiler', 6],
      ['Chips', 10],
      ['Cola', 2],
    ]);
    expect(view.refused).toEqual([]);
  });

  it('shows granted amounts and the refused lines apart once approved', () => {
    const view = memberFlesserkeLines('APPROVED', lines);
    expect(view.decided).toBe(true);
    expect(view.granted.map((l) => [l.itemName, l.shown])).toEqual([
      ['Jupiler', 4],
      ['Cola', 2],
    ]);
    expect(view.refused.map((l) => [l.itemName, l.shown])).toEqual([['Chips', 10]]);
  });

  it('shows nothing as granted on a rejected request', () => {
    const view = memberFlesserkeLines('REJECTED', [line('Jupiler', 6, 'APPROVED')]);
    expect(view.granted).toEqual([]);
    expect(view.refused.map((l) => l.itemName)).toEqual(['Jupiler']);
  });
});

describe('carry rules when the request is edited (M26, like material lines)', () => {
  const before = [
    {
      flesserkeItemId: 'jup',
      quantity: 4,
      requestedQuantity: 6,
      lineStatus: 'APPROVED' as const,
      adminNote: 'meer is er niet',
    },
    {
      flesserkeItemId: 'chips',
      quantity: 10,
      requestedQuantity: 10,
      lineStatus: 'REJECTED' as const,
      adminNote: 'vervalt',
    },
  ];

  it('member: an unchanged amount keeps the team decision, a changed one is a new question', () => {
    const after = carryFlesserkeMemberEdit(before, [
      { flesserkeItemId: 'jup', itemName: 'Jupiler', quantity: 6, requestedQuantity: 6 },
      { flesserkeItemId: 'chips', itemName: 'Chips', quantity: 5, requestedQuantity: 5 },
      { flesserkeItemId: 'cola', itemName: 'Cola', quantity: 2, requestedQuantity: 2 },
    ]);
    expect(after).toEqual([
      {
        flesserkeItemId: 'jup',
        itemName: 'Jupiler',
        quantity: 4,
        requestedQuantity: 6,
        lineStatus: 'APPROVED',
        adminNote: 'meer is er niet',
      },
      {
        flesserkeItemId: 'chips',
        itemName: 'Chips',
        quantity: 5,
        requestedQuantity: 5,
        lineStatus: 'REQUESTED',
        adminNote: null,
      },
      {
        flesserkeItemId: 'cola',
        itemName: 'Cola',
        quantity: 2,
        requestedQuantity: 2,
        lineStatus: 'REQUESTED',
        adminNote: null,
      },
    ]);
    // Geen hulpsleutel die in de database zou belanden.
    expect(after.every((l) => !('itemId' in l))).toBe(true);
  });

  it('team: the decision and what the member asked stay; a product added to an approved request is granted', () => {
    const after = carryFlesserkeTeamEdit(
      before,
      [
        { flesserkeItemId: 'jup', itemName: 'Jupiler', quantity: 5, requestedQuantity: 5 },
        { flesserkeItemId: 'chips', itemName: 'Chips', quantity: 10, requestedQuantity: 10 },
        { flesserkeItemId: 'cola', itemName: 'Cola', quantity: 2, requestedQuantity: 2 },
      ],
      true
    );
    expect(after.map((l) => [l.flesserkeItemId, l.quantity, l.requestedQuantity, l.lineStatus])).toEqual([
      ['jup', 5, 6, 'APPROVED'],
      ['chips', 10, 10, 'REJECTED'],
      ['cola', 2, 2, 'APPROVED'],
    ]);
  });
});

describe('backfilledLineStatus: the migration of existing lines', () => {
  it('follows the request: decided requests were decided as a whole', () => {
    expect(backfilledLineStatus('APPROVED')).toBe('APPROVED');
    expect(backfilledLineStatus('PICKED_UP')).toBe('APPROVED');
    expect(backfilledLineStatus('RETURNED')).toBe('APPROVED');
    expect(backfilledLineStatus('REJECTED')).toBe('REJECTED');
    expect(backfilledLineStatus('REQUESTED')).toBe('REQUESTED');
    expect(backfilledLineStatus('CANCELLED')).toBe('REQUESTED');
  });
});

describe('request-href: where a request lives in beheer', () => {
  it('sends a flesserke-only request to Flesserke, everything else to Materiaal', () => {
    expect(isFlesserkeOnly({ lines: [], flesserkeLines: [{}], depotLines: [] })).toBe(true);
    expect(isFlesserkeOnly({ lines: 1, flesserkeLines: 2 })).toBe(false);
    expect(isFlesserkeOnly({ lines: 0, flesserkeLines: 2, depotLines: 1 })).toBe(false);
    expect(beheerRequestHref({ id: 'r1', lines: 0, flesserkeLines: 3 })).toBe('/beheer/flesserke/aanvragen/r1');
    expect(beheerRequestHref({ id: 'r2', lines: 2, flesserkeLines: 3 })).toBe('/beheer/aanvragen/r2');
    expect(flesserkeRequestHref('r3')).toBe('/beheer/flesserke/aanvragen/r3');
  });
});
