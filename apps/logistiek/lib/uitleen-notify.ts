import type { Owner } from './owner';
import { NOTIFY_KINDS, type NotifyKind } from './uitleen';

/**
 * Wie van het team welke melding krijgt (M21, meeting december 2026).
 *
 * Twee bronnen, die allebei meetellen:
 *
 * - **De adreslijsten per soort** op /beheer/instellingen. Voor gedeelde
 *   mailboxen zoals `logistiek@vtk.be`. Ze krijgen wat ze altijd kregen: nieuwe
 *   en geannuleerde aanvragen in de bundel per uur, meteen als het binnen 24 uur
 *   begint.
 * - **De eigen keuze van een teamlid** (`UitleenNotifyPreference`), per soort en
 *   per gebeurtenis: meteen, per uur of nooit.
 *
 * Eén regel houdt ze uit elkaar: heeft een teamlid voor een soort zelf gekozen,
 * dan valt zijn adres voor die soort uit de lijst. Zo krijgt niemand dezelfde
 * melding twee keer, en doet "nooit" ook wat het zegt voor iemand wiens adres in
 * de lijst staat. Wie niets koos, merkt niets: dan beslist de lijst, zoals
 * vroeger.
 *
 * Alles hier is puur (geen database), zodat de keuze wie wat krijgt in een
 * unit test past. `uitleen-mail.ts` haalt op en verstuurt.
 */

/**
 * De soorten in de teammail. Bovenop de drie van Logistiek ook het Theokot, dat
 * geen adreslijst en geen eigen keuzes heeft: zijn aanvragen gaan naar wie het
 * recht `logistiek.theokot` heeft (`theokotRecipients`).
 */
export const MAIL_KINDS = [...NOTIFY_KINDS, 'theokot'] as const;
export type MailKind = (typeof MAIL_KINDS)[number];

/** De soort voor een materiaalaanvraag van deze eigenaar. */
export function mailKindOf(owner: Owner): MailKind {
  return owner === 'THEOKOT' ? 'theokot' : 'materiaal';
}

export const NOTIFY_EVENTS = ['NEW', 'CHANGED', 'CANCELLED'] as const;
export type NotifyEvent = (typeof NOTIFY_EVENTS)[number];

export const NOTIFY_TIMINGS = ['IMMEDIATE', 'HOURLY', 'NEVER'] as const;
export type NotifyTiming = (typeof NOTIFY_TIMINGS)[number];

export const NOTIFY_EVENT_LABELS: Record<NotifyEvent, string> = {
  NEW: 'Nieuw',
  CHANGED: 'Aangepast',
  CANCELLED: 'Geannuleerd',
};

export const NOTIFY_TIMING_LABELS: Record<NotifyTiming, string> = {
  IMMEDIATE: 'Meteen',
  HOURLY: 'Per uur',
  NEVER: 'Nooit',
};

export const NOTIFY_KIND_LABELS: Record<NotifyKind, string> = {
  materiaal: 'Materiaal',
  flesserke: 'Flesserke',
  transport: 'Transport',
};

export function isNotifyEvent(value: string): value is NotifyEvent {
  return (NOTIFY_EVENTS as readonly string[]).includes(value);
}

export function isNotifyTiming(value: string): value is NotifyTiming {
  return (NOTIFY_TIMINGS as readonly string[]).includes(value);
}

export type KindChoices = Record<NotifyEvent, NotifyTiming>;
export type NotifyChoices = Record<NotifyKind, KindChoices>;

/** Wat een adres in de lijst krijgt: nieuw en geannuleerd, in de bundel. */
export const LIST_CHOICES: KindChoices = { NEW: 'HOURLY', CHANGED: 'NEVER', CANCELLED: 'HOURLY' };

const NOTHING: KindChoices = { NEW: 'NEVER', CHANGED: 'NEVER', CANCELLED: 'NEVER' };

export type PreferenceRow = { kind: NotifyKind; event: NotifyEvent; timing: NotifyTiming };

function normalize(address: string): string {
  return address.trim().toLowerCase();
}

/**
 * Wat er voor één teamlid geldt, om te tonen: per soort zijn eigen keuze, en
 * anders wat de lijst hem stuurt (of niets, als zijn adres er niet in staat).
 */
export function effectiveChoices(
  rows: PreferenceRow[],
  addresses: string[],
  lists: Record<NotifyKind, string[]>
): { choices: NotifyChoices; own: Record<NotifyKind, boolean>; inList: Record<NotifyKind, boolean> } {
  const mine = new Set(addresses.map(normalize));
  const choices = {} as NotifyChoices;
  const own = {} as Record<NotifyKind, boolean>;
  const inList = {} as Record<NotifyKind, boolean>;
  for (const kind of NOTIFY_KINDS) {
    const kindRows = rows.filter((row) => row.kind === kind);
    inList[kind] = lists[kind].some((address) => mine.has(normalize(address)));
    own[kind] = kindRows.length > 0;
    if (own[kind]) {
      choices[kind] = { ...NOTHING };
      for (const row of kindRows) choices[kind][row.event] = row.timing;
    } else {
      choices[kind] = { ...(inList[kind] ? LIST_CHOICES : NOTHING) };
    }
  }
  return { choices, own, inList };
}

/**
 * Een teamlid met een eigen keuze, klaar om naar te versturen.
 *
 * `choices` bevat enkel de soorten waarvoor hij zelf koos. `addresses` zijn al
 * zijn adressen (universiteit en persoonlijk), om hem in de lijst te herkennen;
 * `to` is het adres waarnaar hij mail wil.
 */
export type TeamRecipient = {
  userId: string;
  to: string;
  addresses: string[];
  choices: Partial<Record<NotifyKind, KindChoices>>;
};

/** De adreslijst van een soort, zonder wie voor die soort zelf koos. */
export function listRecipients(kind: NotifyKind, list: string[], members: TeamRecipient[]): string[] {
  const own = new Set(
    members.filter((member) => member.choices[kind]).flatMap((member) => member.addresses.map(normalize))
  );
  const seen = new Set<string>();
  return list.filter((address) => {
    const key = normalize(address);
    if (own.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Hoe ver de nieuwe aanvraag zelf al gemeld is; `null` als ze van voor deze wachtrij is. */
export type NoticeState = { instantDone: boolean; digestDone: boolean };

/**
 * Kreeg dit teamlid de nieuwe aanvraag al te zien?
 *
 * Een wijziging of annulatie van iets wat je nog niet zag, is ruis: de bundel
 * brengt straks de aanvraag zoals ze nu is, of niets als ze er niet meer is.
 */
function sawNew(timing: NotifyTiming, newNotice: NoticeState | null): boolean {
  if (!newNotice) return true;
  if (timing === 'IMMEDIATE') return newNotice.instantDone;
  if (timing === 'HOURLY') return newNotice.digestDone;
  return true;
}

function uniqueAddresses(addresses: string[]): string[] {
  const seen = new Set<string>();
  return addresses.filter((address) => {
    const key = normalize(address);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Naar wie een gebeurtenis meteen gaat: wie "meteen" koos, en als het binnen 24
 * uur begint ook wie "per uur" koos (de bundel wacht dan niet, net als bij de
 * lijst). Nooit naar wie de aanvraag zelf indiende.
 */
export function instantRecipients(input: {
  kind: NotifyKind;
  event: NotifyEvent;
  urgent: boolean;
  requesterId: string;
  members: TeamRecipient[];
  newNotice: NoticeState | null;
}): string[] {
  const { kind, event, urgent, requesterId, members, newNotice } = input;
  return uniqueAddresses(
    members.flatMap((member) => {
      const choices = member.choices[kind];
      if (!choices || member.userId === requesterId) return [];
      const timing = choices[event];
      if (timing !== 'IMMEDIATE' && !(urgent && timing === 'HOURLY')) return [];
      if (event !== 'NEW' && !sawNew(choices.NEW, newNotice)) return [];
      return [member.to];
    })
  );
}

/** Een gebeurtenis in de wachtrij, zoals de bundel ze bekijkt. */
export type PendingNotice = {
  id: string;
  event: NotifyEvent;
  requestKey: string;
  requesterId: string;
  createdAt: Date;
  instantDone: boolean;
  digestDone: boolean;
  /**
   * De aanvraag is er niet meer of is intussen beslist: een "nieuw" over een
   * aanvraag die al goedgekeurd is, of een wijziging aan iets dat afgewezen is,
   * zegt niets meer.
   */
  stale: boolean;
};

export type DigestMail = { to: string[]; NEW: string[]; CHANGED: string[]; CANCELLED: string[] };

/**
 * Wat elk teamlid in de bundel krijgt, één mail per verschillende inhoud.
 *
 * Per teamlid: de gebeurtenissen die hij per uur wil en nog niet kreeg, plus die
 * hij meteen wou maar die door de rem niet meteen vertrokken. Per aanvraag één
 * regel: nieuw en geannuleerd in dezelfde bundel heffen elkaar op (net zoals de
 * lijst een aanvraag die niemand zag, stil laat verdwijnen), een nieuwe aanvraag
 * toont al haar wijzigingen, en van meerdere wijzigingen telt de laatste.
 */
export function digestPlan(kind: NotifyKind, notices: PendingNotice[], members: TeamRecipient[]): DigestMail[] {
  const byAddress = new Map<string, { to: string; ids: Set<string> }>();

  for (const member of members) {
    const choices = member.choices[kind];
    if (!choices) continue;
    const mine = notices.filter((notice) => {
      if (notice.requesterId === member.userId) return false;
      const timing = choices[notice.event];
      if (timing === 'HOURLY') return !notice.digestDone;
      if (timing === 'IMMEDIATE') return !notice.instantDone;
      return false;
    });

    const perRequest = new Map<string, PendingNotice[]>();
    for (const notice of mine) {
      perRequest.set(notice.requestKey, [...(perRequest.get(notice.requestKey) ?? []), notice]);
    }
    const kept: string[] = [];
    for (const group of perRequest.values()) {
      const fresh = group.find((notice) => notice.event === 'NEW');
      const cancelled = group.find((notice) => notice.event === 'CANCELLED');
      if (fresh && cancelled) continue;
      if (fresh) {
        if (!fresh.stale) kept.push(fresh.id);
        continue;
      }
      if (cancelled) {
        kept.push(cancelled.id);
        continue;
      }
      const latest = group
        .filter((notice) => notice.event === 'CHANGED')
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      if (latest && !latest.stale) kept.push(latest.id);
    }
    if (kept.length === 0) continue;

    const key = normalize(member.to);
    const entry = byAddress.get(key) ?? { to: member.to, ids: new Set<string>() };
    for (const id of kept) entry.ids.add(id);
    byAddress.set(key, entry);
  }

  // Wie precies hetzelfde krijgt, krijgt één mail samen (in kopie), zoals de
  // lijst: drie losse mails met dezelfde inhoud lezen als drie aanvragen.
  const order = new Map(notices.map((notice, index) => [notice.id, index]));
  const eventOf = new Map(notices.map((notice) => [notice.id, notice.event]));
  const byContent = new Map<string, DigestMail>();
  for (const { to, ids } of byAddress.values()) {
    const sorted = [...ids].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    const key = sorted.join(',');
    const mail = byContent.get(key);
    if (mail) {
      mail.to.push(to);
      continue;
    }
    const fresh: DigestMail = { to: [to], NEW: [], CHANGED: [], CANCELLED: [] };
    for (const id of sorted) fresh[eventOf.get(id)!].push(id);
    byContent.set(key, fresh);
  }
  return [...byContent.values()];
}

/**
 * De mails van een bundel versturen, en zeggen welke gebeurtenissen de volgende
 * ronde opnieuw moeten (M21).
 *
 * Eén gebeurtenis zit vaak in meer dan één mail: teamleden met een andere
 * inhoud krijgen elk hun eigen mail. Vroeger bleef een gebeurtenis open zodra
 * één van die mails mislukte, en dan kreeg wie haar wél ontving ze een uur later
 * opnieuw. Per ontvanger bijhouden wat hij al kreeg, vraagt een tabel die er
 * niet is; daarom telt een gebeurtenis als verstuurd zodra **één** mail met haar
 * erin vertrok. Wie in een mislukte mail stond, krijgt ze dan niet nog eens:
 * zijn adres staat in `failedTo`, en de oproeper zet dat in het log, zodat het
 * team ziet wie er iets miste.
 *
 * `send` geeft `true` (vertrokken), `false` (mislukt) of `null` (er was niets
 * te versturen, bv. de aanvraag is weg) terug. Een gebeurtenis die enkel in een
 * mislukte mail zat, blijft open voor de volgende ronde.
 */
export async function sendDigestPlans(
  plans: DigestMail[],
  send: (plan: DigestMail) => Promise<boolean | null>
): Promise<{ retry: Set<string>; sentAny: boolean; failedTo: string[] }> {
  const delivered = new Set<string>();
  const failed = new Set<string>();
  const failedTo: string[] = [];
  let sentAny = false;
  for (const plan of plans) {
    const outcome = await send(plan);
    if (outcome === null) continue;
    const ids = [...plan.NEW, ...plan.CHANGED, ...plan.CANCELLED];
    if (outcome) {
      sentAny = true;
      for (const id of ids) delivered.add(id);
    } else {
      failedTo.push(...plan.to);
      for (const id of ids) failed.add(id);
    }
  }
  const retry = new Set([...failed].filter((id) => !delivered.has(id)));
  return { retry, sentAny, failedTo };
}

/**
 * Eén regel per teamlid voor de kop van het dichtgeklapte blok: per soort wat
 * er komt, en "niets" voor een soort die stil blijft.
 */
export function choicesSummary(choices: NotifyChoices): string {
  return NOTIFY_KINDS.map((kind) => {
    const parts = NOTIFY_EVENTS.filter((event) => choices[kind][event] !== 'NEVER').map(
      (event) => `${NOTIFY_EVENT_LABELS[event].toLowerCase()} ${NOTIFY_TIMING_LABELS[choices[kind][event]].toLowerCase()}`
    );
    return `${NOTIFY_KIND_LABELS[kind]}: ${parts.length > 0 ? parts.join(', ') : 'niets'}`;
  }).join('; ');
}

/** De negen keuzes uit een formulier, of `null` als er een ontbreekt of niet klopt. */
export function parseChoices(get: (name: string) => string | null): NotifyChoices | null {
  const choices = {} as NotifyChoices;
  for (const kind of NOTIFY_KINDS) {
    choices[kind] = { ...NOTHING };
    for (const event of NOTIFY_EVENTS) {
      const value = get(`${kind}-${event}`);
      if (value === null || !isNotifyTiming(value)) return null;
      choices[kind][event] = value;
    }
  }
  return choices;
}
