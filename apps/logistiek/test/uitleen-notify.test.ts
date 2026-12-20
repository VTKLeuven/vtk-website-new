import { describe, expect, it } from 'vitest';
import {
  choicesSummary,
  digestPlan,
  effectiveChoices,
  instantRecipients,
  listRecipients,
  parseChoices,
  sendDigestPlans,
  type DigestMail,
  type KindChoices,
  type PendingNotice,
  type TeamRecipient,
} from '@/lib/uitleen-notify';

/**
 * Wie van het team welke melding krijgt (M21). De database en het versturen
 * staan in `scenarios-meldingen.integration.ts`; hier enkel de keuze.
 */

const lists = { materiaal: ['logistiek@vtk.be', 'Anna@vtk.be'], flesserke: [], transport: ['logistiek@vtk.be'] };

function member(userId: string, to: string, choices: TeamRecipient['choices'], extra: string[] = []): TeamRecipient {
  return { userId, to, addresses: [to, ...extra], choices };
}

const k = (NEW: KindChoices['NEW'], CHANGED: KindChoices['CHANGED'], CANCELLED: KindChoices['CANCELLED']) => ({
  NEW,
  CHANGED,
  CANCELLED,
});

function notice(id: string, extra: Partial<PendingNotice> = {}): PendingNotice {
  return {
    id,
    event: 'NEW',
    requestKey: id,
    requesterId: 'lid',
    createdAt: new Date(2026, 11, 19, 10, Number(id.replace(/\D/g, '') || 0)),
    instantDone: false,
    digestDone: false,
    stale: false,
    ...extra,
  };
}

describe('effectiveChoices', () => {
  it('toont de lijst voor wie niets koos en in de lijst staat', () => {
    const { choices, own, inList } = effectiveChoices([], ['anna@vtk.be', 'anna@gmail.com'], lists);
    expect(own.materiaal).toBe(false);
    expect(inList).toEqual({ materiaal: true, flesserke: false, transport: false });
    expect(choices.materiaal).toEqual(k('HOURLY', 'NEVER', 'HOURLY'));
    expect(choices.transport).toEqual(k('NEVER', 'NEVER', 'NEVER'));
  });

  it('neemt de eigen keuze per soort, ook als het adres in de lijst staat', () => {
    const { choices, own } = effectiveChoices(
      [{ kind: 'materiaal', event: 'NEW', timing: 'IMMEDIATE' }],
      ['anna@vtk.be'],
      lists
    );
    expect(own.materiaal).toBe(true);
    // Wat niet bewaard is, is "nooit"; de lijst telt voor deze soort niet meer.
    expect(choices.materiaal).toEqual(k('IMMEDIATE', 'NEVER', 'NEVER'));
  });
});

describe('listRecipients', () => {
  const anna = member('anna', 'anna@gmail.com', { materiaal: k('NEVER', 'NEVER', 'NEVER') }, ['anna@vtk.be']);

  it('laat de lijst ongemoeid zolang niemand zelf koos', () => {
    expect(listRecipients('materiaal', lists.materiaal, [])).toEqual(['logistiek@vtk.be', 'Anna@vtk.be']);
  });

  it('haalt wie zelf koos uit de lijst van die soort, op elk van zijn adressen', () => {
    expect(listRecipients('materiaal', lists.materiaal, [anna])).toEqual(['logistiek@vtk.be']);
    // Voor een soort waar ze niets koos, blijft ze staan.
    expect(listRecipients('transport', ['anna@vtk.be'], [anna])).toEqual(['anna@vtk.be']);
  });

  it('ontdubbelt adressen zonder op hoofdletters te letten', () => {
    expect(listRecipients('materiaal', ['a@vtk.be', 'A@VTK.be'], [])).toEqual(['a@vtk.be']);
  });
});

describe('instantRecipients', () => {
  const meteen = member('m', 'meteen@vtk.be', { materiaal: k('IMMEDIATE', 'IMMEDIATE', 'IMMEDIATE') });
  const perUur = member('u', 'uur@vtk.be', { materiaal: k('HOURLY', 'HOURLY', 'HOURLY') });
  const nooit = member('n', 'nooit@vtk.be', { materiaal: k('NEVER', 'NEVER', 'NEVER') });
  const members = [meteen, perUur, nooit];
  const base = { kind: 'materiaal' as const, requesterId: 'lid', members, newNotice: null };

  it('stuurt meteen enkel naar wie meteen koos', () => {
    expect(instantRecipients({ ...base, event: 'NEW', urgent: false })).toEqual(['meteen@vtk.be']);
  });

  it('neemt wie per uur koos mee als het binnen 24 uur begint', () => {
    expect(instantRecipients({ ...base, event: 'NEW', urgent: true })).toEqual(['meteen@vtk.be', 'uur@vtk.be']);
  });

  it('stuurt niets naar wie de aanvraag zelf indiende', () => {
    expect(instantRecipients({ ...base, event: 'NEW', urgent: true, requesterId: 'm' })).toEqual(['uur@vtk.be']);
  });

  it('meldt geen annulatie van een aanvraag die het teamlid nog niet zag', () => {
    const late = member('l', 'laat@vtk.be', { materiaal: k('HOURLY', 'NEVER', 'IMMEDIATE') });
    const pending = { instantDone: true, digestDone: false };
    expect(
      instantRecipients({ ...base, members: [meteen, late], event: 'CANCELLED', urgent: false, newNotice: pending })
    ).toEqual(['meteen@vtk.be']);
    // Zag hij ze wel (de bundel vertrok), dan wel.
    expect(
      instantRecipients({
        ...base,
        members: [late],
        event: 'CANCELLED',
        urgent: false,
        newNotice: { instantDone: true, digestDone: true },
      })
    ).toEqual(['laat@vtk.be']);
  });

  it('kijkt enkel naar de soort van de aanvraag', () => {
    expect(instantRecipients({ ...base, kind: 'transport', event: 'NEW', urgent: true })).toEqual([]);
  });

  it('stuurt naar een gedeeld adres maar één keer', () => {
    const twin = member('t', 'MEteen@vtk.be', { materiaal: k('IMMEDIATE', 'NEVER', 'NEVER') });
    expect(instantRecipients({ ...base, members: [meteen, twin], event: 'NEW', urgent: false })).toEqual([
      'meteen@vtk.be',
    ]);
  });
});

describe('digestPlan', () => {
  it('geeft wie per uur koos wat de bundel nog niet bracht', () => {
    const perUur = member('u', 'uur@vtk.be', { materiaal: k('HOURLY', 'NEVER', 'HOURLY') });
    const plan = digestPlan('materiaal', [notice('n1'), notice('n2', { digestDone: true })], [perUur]);
    expect(plan).toEqual([{ to: ['uur@vtk.be'], NEW: ['n1'], CHANGED: [], CANCELLED: [] }]);
  });

  it('brengt wat door de rem niet meteen vertrok ook naar wie meteen koos', () => {
    const meteen = member('m', 'meteen@vtk.be', { materiaal: k('IMMEDIATE', 'NEVER', 'NEVER') });
    const plan = digestPlan(
      'materiaal',
      [notice('n1', { instantDone: false }), notice('n2', { instantDone: true })],
      [meteen]
    );
    expect(plan).toEqual([{ to: ['meteen@vtk.be'], NEW: ['n1'], CHANGED: [], CANCELLED: [] }]);
  });

  it('laat nieuw en geannuleerd in dezelfde bundel elkaar opheffen', () => {
    const perUur = member('u', 'uur@vtk.be', { materiaal: k('HOURLY', 'HOURLY', 'HOURLY') });
    const plan = digestPlan(
      'materiaal',
      [
        notice('n1', { requestKey: 'a' }),
        notice('n2', { requestKey: 'a', event: 'CHANGED' }),
        notice('n3', { requestKey: 'a', event: 'CANCELLED' }),
      ],
      [perUur]
    );
    expect(plan).toEqual([]);
  });

  it('toont een nieuwe aanvraag zonder haar wijzigingen, en van de wijzigingen de laatste', () => {
    const perUur = member('u', 'uur@vtk.be', { materiaal: k('HOURLY', 'HOURLY', 'HOURLY') });
    const plan = digestPlan(
      'materiaal',
      [
        notice('n1', { requestKey: 'a' }),
        notice('n2', { requestKey: 'a', event: 'CHANGED' }),
        notice('n3', { requestKey: 'b', event: 'CHANGED' }),
        notice('n4', { requestKey: 'b', event: 'CHANGED' }),
      ],
      [perUur]
    );
    expect(plan).toEqual([{ to: ['uur@vtk.be'], NEW: ['n1'], CHANGED: ['n4'], CANCELLED: [] }]);
  });

  it('slaat een nieuwe aanvraag over die intussen beslist is', () => {
    const perUur = member('u', 'uur@vtk.be', { materiaal: k('HOURLY', 'NEVER', 'NEVER') });
    expect(digestPlan('materiaal', [notice('n1', { stale: true })], [perUur])).toEqual([]);
  });

  it('bundelt wie hetzelfde krijgt in één mail en splitst wie iets anders krijgt', () => {
    const a = member('a', 'a@vtk.be', { materiaal: k('HOURLY', 'NEVER', 'HOURLY') });
    const b = member('b', 'b@vtk.be', { materiaal: k('HOURLY', 'NEVER', 'HOURLY') });
    const c = member('c', 'c@vtk.be', { materiaal: k('NEVER', 'NEVER', 'HOURLY') });
    const plan = digestPlan(
      'materiaal',
      [notice('n1', { requestKey: 'x' }), notice('n2', { requestKey: 'y', event: 'CANCELLED' })],
      [a, b, c]
    );
    expect(plan).toEqual([
      { to: ['a@vtk.be', 'b@vtk.be'], NEW: ['n1'], CHANGED: [], CANCELLED: ['n2'] },
      { to: ['c@vtk.be'], NEW: [], CHANGED: [], CANCELLED: ['n2'] },
    ]);
  });

  it('stuurt een teamlid niets over zijn eigen aanvraag', () => {
    const a = member('lid', 'a@vtk.be', { materiaal: k('HOURLY', 'HOURLY', 'HOURLY') });
    expect(digestPlan('materiaal', [notice('n1')], [a])).toEqual([]);
  });
});

describe('formulier en samenvatting', () => {
  it('leest alle negen keuzes, of geen', () => {
    const values: Record<string, string> = {};
    for (const kind of ['materiaal', 'flesserke', 'transport']) {
      for (const event of ['NEW', 'CHANGED', 'CANCELLED']) values[`${kind}-${event}`] = 'NEVER';
    }
    values['transport-NEW'] = 'IMMEDIATE';
    const parsed = parseChoices((name) => values[name] ?? null);
    expect(parsed?.transport).toEqual(k('IMMEDIATE', 'NEVER', 'NEVER'));
    expect(parseChoices((name) => (name === 'flesserke-CHANGED' ? 'SOMS' : values[name]))).toBeNull();
    expect(parseChoices((name) => (name === 'materiaal-NEW' ? null : values[name]))).toBeNull();

    expect(choicesSummary(parsed!)).toBe('Materiaal: niets; Flesserke: niets; Transport: nieuw meteen');
  });
});

describe('sendDigestPlans', () => {
  // Twee teamleden met een andere inhoud: n1 zit in beide mails, n2 enkel in
  // die van Bart. De mail naar Bart mislukt.
  const plans: DigestMail[] = [
    { to: ['an@vtk.be'], NEW: ['n1'], CHANGED: [], CANCELLED: [] },
    { to: ['bart@vtk.be'], NEW: ['n1', 'n2'], CHANGED: [], CANCELLED: [] },
  ];
  const fakeSender = (fails: string[]) => {
    const sent: string[] = [];
    const send = async (plan: DigestMail) => {
      if (fails.includes(plan.to[0])) return false;
      sent.push(plan.to[0]);
      return true;
    };
    return { sent, send };
  };

  it('een gebeurtenis die bij één ontvanger aankwam, gaat niet nog eens naar hem', async () => {
    const { sent, send } = fakeSender(['bart@vtk.be']);
    const result = await sendDigestPlans(plans, send);
    expect(sent).toEqual(['an@vtk.be']);
    expect(result.sentAny).toBe(true);
    // n1 staat afgevinkt: An kreeg haar, en een volgende ronde stuurt ze An niet
    // opnieuw. Enkel n2, die nergens aankwam, blijft open.
    expect([...result.retry]).toEqual(['n2']);
    expect(result.failedTo).toEqual(['bart@vtk.be']);
  });

  it('mislukt alles, dan blijft alles open', async () => {
    const { send } = fakeSender(['an@vtk.be', 'bart@vtk.be']);
    const result = await sendDigestPlans(plans, send);
    expect(result.sentAny).toBe(false);
    expect([...result.retry].sort()).toEqual(['n1', 'n2']);
  });

  it('een mail zonder inhoud telt niet als mislukt', async () => {
    const result = await sendDigestPlans(plans, async () => null);
    expect(result).toEqual({ retry: new Set(), sentAny: false, failedTo: [] });
  });
});
