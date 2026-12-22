import { describe, expect, it } from 'vitest';
import {
  GMAIL_OVERLAP_MS,
  buildGmailQuery,
  gmailInternalDate,
  gmailSearchStart,
  isCollectEnGoSender,
  normalizeMailbox,
  readGmailSettings,
  readGmailState,
} from '@/lib/collectengo/gmail-core';

describe('isCollectEnGoSender', () => {
  it('herkent een rechtstreekse mail van Collect&Go', () => {
    expect(isCollectEnGoSender({ From: 'Collect&Go <noreply@collectandgo.be>' })).toBe(true);
  });

  it('herkent Collect&Go achter het groepsadres, in Reply-To of X-Original-From', () => {
    const viaGroup = { From: "'Collect&Go' via Logistiek <logistiek@vtk.be>" };
    expect(isCollectEnGoSender(viaGroup)).toBe(true);
    expect(
      isCollectEnGoSender({ From: 'Logistiek <logistiek@vtk.be>', 'Reply-To': 'noreply@collectandgo.be' })
    ).toBe(true);
    expect(
      isCollectEnGoSender({ From: 'logistiek@vtk.be', 'X-Original-From': 'Collect & Go <info@colruyt.be>' })
    ).toBe(true);
  });

  it('laat een doorgestuurde mail van iemand van Logistiek liggen', () => {
    expect(
      isCollectEnGoSender({ From: 'Sam Voorbeeld <logistiek_2627@vtk.be>', Subject: 'Fwd: Collect&Go bestelling' })
    ).toBe(false);
  });

  it('volgt de filter uit de omgeving', () => {
    expect(isCollectEnGoSender({ From: 'noreply@colruytgroup.com' }, 'colruytgroup')).toBe(true);
    expect(isCollectEnGoSender({ From: 'noreply@colruytgroup.com' })).toBe(false);
  });
});

describe('zoekvenster', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  const since = new Date('2026-12-20T23:00:00Z');

  it('begint bij de startdatum zolang er nog niets verwerkt is', () => {
    const settings = { enabled: true, mailbox: '', since };
    expect(gmailSearchStart(settings, readGmailState(null), now)).toBe(since.getTime());
  });

  it('begint daarna bij de laatst verwerkte mail, nooit vóór de startdatum', () => {
    const settings = { enabled: true, mailbox: '', since };
    const later = since.getTime() + 3_600_000;
    expect(gmailSearchStart(settings, { ...readGmailState(null), cursor: later }, now)).toBe(later);
    expect(gmailSearchStart(settings, { ...readGmailState(null), cursor: 5 }, now)).toBe(since.getTime());
  });

  it('zoekt breed, met twee minuten overlap in seconden', () => {
    const query = buildGmailQuery(since.getTime());
    expect(query).toContain('reservatienummer');
    expect(query).toContain('collectandgo');
    expect(query).toContain(`after:${(since.getTime() - GMAIL_OVERLAP_MS) / 1000}`);
  });
});

describe('instelling en status uit de database', () => {
  it('leest een lege of kapotte waarde als uit', () => {
    expect(readGmailSettings(null)).toEqual({ enabled: false, mailbox: '', since: null });
    expect(readGmailSettings({ enabled: 'ja', since: 'gisteren' })).toEqual({ enabled: false, mailbox: '', since: null });
  });

  it('leest een ingevulde waarde', () => {
    const value = { enabled: true, mailbox: ' Logistiek@VTK.be ', since: '2026-12-21T23:00:00.000Z' };
    expect(readGmailSettings(value)).toEqual({
      enabled: true,
      mailbox: 'logistiek@vtk.be',
      since: new Date('2026-12-21T23:00:00.000Z'),
    });
  });

  it('houdt hoogstens vijf onleesbare mails bij', () => {
    const state = readGmailState({ cursor: 12, unreadable: ['a', 'b', 'c', 'd', 'e', 'f', 7] });
    expect(state.cursor).toBe(12);
    expect(state.unreadable).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('aanvaardt een mailadres of leeg, en weigert de rest', () => {
    expect(normalizeMailbox(' Youtrack@VTK.be ')).toBe('youtrack@vtk.be');
    expect(normalizeMailbox('')).toBe('');
    expect(normalizeMailbox('logistiek')).toBeNull();
  });

  it('leest de internalDate van Gmail', () => {
    expect(gmailInternalDate('1766400000000')).toBe(1766400000000);
    expect(gmailInternalDate(undefined)).toBeNull();
    expect(gmailInternalDate('x')).toBeNull();
  });
});
