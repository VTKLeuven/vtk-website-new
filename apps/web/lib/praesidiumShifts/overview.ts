import "server-only";

import { loadPostNames } from "@/lib/shift/postNames";
import {
  listPhones,
  loadRoster,
  loadSiteParticipations,
  loadYearLists,
  toStatsList,
  type RosterMember,
} from "@/lib/praesidiumShifts/server";
import {
  detectedOpenSlots,
  entryCounts,
  entryOnCountedPart,
  entryUser,
  entryWeight,
  listWeights,
  nameIndex,
  nameUser,
  standings,
  summarizeList,
  weightedAverage,
  type Averages,
  type SlotStat,
  type StatsName,
} from "@/lib/praesidiumShifts/stats";

/*
 * Wat de schermen van het shiftenoverzicht tonen, als gewone objecten die naar
 * een clientcomponent mogen: datums als `yyyy-mm-dd` of ISO-tekst, geen Maps.
 */

export type OverviewListRow = {
  id: string;
  kind: "EVENT" | "WEEKLY";
  status: "DRAFT" | "ACTIVE";
  name: string;
  eventDate: string | null;
  expectedPerMember: number | null;
  counted: number;
  praesidium: number;
  others: number;
  unresolvedNames: number;
  unresolvedShifts: number;
  openSlots: number | null;
  /** Gemiddelde per praesidiumlid op deze lijst. */
  average: number;
  /** Hoeveel praesidiumleden de richtlijn haalden (van wie meetelt). */
  metTarget: number | null;
  /**
   * Hoeveel praesidiumleden op deze lijst overgeslagen worden, hoeveel er voor
   * een deel meetellen, en hoeveel er meetellen (ook wie voor een deel).
   */
  skipped: number;
  partial: number;
  participants: number;
};

export type OverviewEntry = {
  listId: string;
  sheet: string;
  /** Met `sheet` en `nameKey` het adres van het vakje, voor een keuze per vakje. */
  cell: string;
  nameKey: string;
  slot: string | null;
  role: string | null;
  date: string | null;
  weight: number;
  label: string;
  /** Op deze lijst wordt dit lid overgeslagen: het vakje telt niet. */
  skipped: boolean;
  /**
   * `counts`: telt voor dit lid, zoals de naam zegt. `given`: met de hand aan
   * dit lid gegeven. `excluded`: met de hand op "telt niet mee" gezet.
   * `away`: met de hand aan iemand anders gegeven; telt niet voor dit lid.
   */
  state: "counts" | "given" | "excluded" | "away";
  /** Bij `given` van wie het volgens de naam was (of de naam zelf), bij `away` aan wie. */
  other: string | null;
};

export type OverviewSiteShift = {
  shiftId: string;
  name: string;
  startTime: string;
  post: string | null;
  necessary: boolean;
  /** De shift hoort bij een post van dit lid zelf (Fakbar op een Fakbarshift). */
  ownPost: boolean;
  /** Bij een shift van de eigen post: iemand keurde ze goed in het overzicht. */
  approved: boolean;
};

export type OverviewMember = {
  userId: string;
  name: string;
  posts: string[];
  phone: string | null;
  /** Het nummer komt uit het overzicht van een shiftenlijst, niet uit het profiel. */
  phoneFromList: boolean;
  lists: number;
  perList: Record<string, number>;
  siteNecessary: number;
  siteVoluntary: number;
  site: number;
  total: number;
  weeklyPast: number;
  weeklyUpcoming: number;
  /** Lijsten waarop dit lid niet (0) of voor een deel meetelt, met hun gewicht. */
  listWeights: Record<string, number>;
  /**
   * Waarmee dit lid vergeleken wordt: het gemiddelde zonder de overgeslagen
   * lijsten, en met het deel van de lijsten waarop het voor een deel meetelt.
   */
  expectedLists: number;
  expectedTotal: number;
  expectedWeekly: number;
  entries: OverviewEntry[];
  siteShifts: OverviewSiteShift[];
  /** Shiften van de eigen post die nog niemand goedkeurde: het rode bolletje. */
  ownPostOpen: number;
  weekly: OverviewEntry[];
};

export type Overview = {
  year: number;
  roster: RosterMember[];
  members: OverviewMember[];
  averages: Averages;
  eventLists: OverviewListRow[];
  weeklyLists: OverviewListRow[];
};

function isoDay(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

export async function buildOverview(year: number, locale: "nl" | "en", now = new Date()): Promise<Overview> {
  const [roster, { lists, entries, names, exemptions }] = await Promise.all([loadRoster(year, locale), loadYearLists(year)]);
  const memberIds = roster.map((m) => m.userId);
  const [participations, phones, postNames] = await Promise.all([
    loadSiteParticipations(year, memberIds),
    listPhones(memberIds.filter((id) => !roster.find((m) => m.userId === id)?.phone)),
    loadPostNames(locale),
  ]);

  const statsLists = lists.map(toStatsList);
  const active = lists.filter((l) => l.status === "ACTIVE");
  const activeEvent = statsLists.filter((l) => l.kind === "EVENT" && active.some((a) => a.id === l.id));
  const activeWeekly = statsLists.filter((l) => l.kind === "WEEKLY" && active.some((a) => a.id === l.id));
  const statsNames: StatsName[] = names;

  const { rows: totals, averages, listAverages } = standings({
    memberIds,
    eventLists: activeEvent,
    weeklyLists: activeWeekly,
    entries,
    names: statsNames,
    siteShifts: participations.map((p) => ({
      shiftId: p.shiftId,
      userId: p.userId,
      necessary: Boolean(p.praesidiumNecessity),
    })),
    exemptions,
    now,
  });
  const skippedPairs = new Set(exemptions.filter((e) => e.weight === 0).map((e) => `${e.listId}\u0000${e.userId}`));

  // Per lid de vakjes en shiften, voor het detailvenster. Een vakje dat met de
  // hand geregeld is, staat ook bij wie de naam volgens de lijst is: zo ziet de
  // vice waarom die minder heeft, en kan hij het terugzetten.
  const index = nameIndex(statsNames);
  const byId = new Map(statsLists.map((l) => [l.id, l]));
  const labels = new Map(names.map((n) => [`${n.listId}\u0000${n.nameKey}`, n.label]));
  const memberName = new Map(roster.map((m) => [m.userId, m.name]));
  const entriesByUser = new Map<string, OverviewEntry[]>();
  const weeklyByUser = new Map<string, OverviewEntry[]>();
  const push = (target: Map<string, OverviewEntry[]>, userId: string, row: OverviewEntry) => {
    const bucket = target.get(userId) ?? [];
    bucket.push(row);
    target.set(userId, bucket);
  };
  for (const entry of entries) {
    const list = byId.get(entry.listId);
    if (!list || !active.some((a) => a.id === list.id) || !entryOnCountedPart(list, entry)) continue;
    const owner = entryCounts(list, entry) ? entryUser(index, entry) : null;
    const named = nameUser(index, entry);
    const label = labels.get(`${entry.listId}\u0000${entry.nameKey}`) ?? entry.rawName;
    const row = (userId: string, state: OverviewEntry["state"], other: string | null): OverviewEntry => ({
      listId: entry.listId,
      sheet: entry.sheet,
      cell: entry.cell,
      nameKey: entry.nameKey,
      slot: entry.slot,
      role: entry.role,
      date: isoDay(entry.date),
      weight: entryWeight(list, entry),
      label,
      skipped: skippedPairs.has(`${entry.listId}\u0000${userId}`),
      state,
      other,
    });
    // De wekelijkse roosters tonen enkel wat telt; het detail toont ze als één zin.
    if (list.kind === "WEEKLY") {
      if (owner) push(weeklyByUser, owner, row(owner, "counts", null));
      continue;
    }
    if (!entry.override) {
      if (owner) push(entriesByUser, owner, row(owner, "counts", null));
    } else if (!owner) {
      if (named) push(entriesByUser, named, row(named, "excluded", null));
    } else if (owner === named) {
      push(entriesByUser, owner, row(owner, "counts", null));
    } else {
      push(entriesByUser, owner, row(owner, "given", named ? memberName.get(named) ?? label : label));
      if (named) push(entriesByUser, named, row(named, "away", memberName.get(owner) ?? null));
    }
  }
  const codesByUser = new Map(roster.map((m) => [m.userId, m.postCodes]));
  const siteByUser = new Map<string, OverviewSiteShift[]>();
  for (const p of participations) {
    const bucket = siteByUser.get(p.userId) ?? [];
    bucket.push({
      shiftId: p.shiftId,
      name: p.shift.name,
      startTime: p.shift.startTime.toISOString(),
      post: p.shift.post ? postNames[p.shift.post] ?? p.shift.post : null,
      necessary: Boolean(p.praesidiumNecessity),
      ownPost: Boolean(p.shift.post && codesByUser.get(p.userId)?.includes(p.shift.post)),
      approved: Boolean(p.praesidiumOwnPostApproval),
    });
    siteByUser.set(p.userId, bucket);
  }

  const byDate = (a: OverviewEntry, b: OverviewEntry) =>
    (a.date ?? "").localeCompare(b.date ?? "") || (a.slot ?? "").localeCompare(b.slot ?? "");
  const members: OverviewMember[] = roster.map((member) => {
    const total = totals.find((t) => t.userId === member.userId)!;
    const listPhone = member.phone ? null : phones.get(member.userId) ?? null;
    return {
      userId: member.userId,
      name: member.name,
      posts: member.posts,
      phone: member.phone ?? listPhone,
      phoneFromList: !member.phone && Boolean(listPhone),
      lists: total.lists,
      perList: Object.fromEntries(total.perList),
      siteNecessary: total.siteNecessary,
      siteVoluntary: total.siteVoluntary,
      site: total.site,
      total: total.total,
      weeklyPast: total.weeklyPast,
      weeklyUpcoming: total.weeklyUpcoming,
      listWeights: Object.fromEntries(total.listWeights),
      expectedLists: total.expectedLists,
      expectedTotal: total.expectedTotal,
      expectedWeekly: total.expectedWeekly,
      entries: (entriesByUser.get(member.userId) ?? []).sort(byDate),
      siteShifts: siteByUser.get(member.userId) ?? [],
      ownPostOpen: (siteByUser.get(member.userId) ?? []).filter((s) => s.ownPost && !s.approved).length,
      weekly: (weeklyByUser.get(member.userId) ?? []).sort(byDate),
    };
  });

  const listRow = (list: (typeof lists)[number]): OverviewListRow => {
    const stats = byId.get(list.id)!;
    const weights = listWeights(exemptions, list.id);
    const weightOf = (userId: string) => weights.get(userId) ?? 1;
    const summary = summarizeList(stats, entries, statsNames, weights);
    const counted = roster.filter((m) => weightOf(m.userId) > 0);
    // Zoals op de lijst staat: wie voor 50% meetelt, haalt de richtlijn met
    // dezelfde shiften als een ander, enkel zijn verschil weegt minder.
    const perMember = counted.map((m) => (summary.perUser.get(m.userId) ?? 0) / weightOf(m.userId));
    const average =
      listAverages.get(list.id)?.average ??
      weightedAverage(counted.map((m, i) => ({ value: perMember[i], weight: weightOf(m.userId) })));
    return {
      id: list.id,
      kind: list.kind,
      status: list.status,
      name: list.name,
      eventDate: isoDay(list.eventDate),
      expectedPerMember: list.expectedPerMember,
      counted: summary.counted,
      praesidium: summary.praesidium,
      others: summary.others,
      unresolvedNames: summary.unresolvedNames,
      unresolvedShifts: summary.unresolvedShifts,
      skipped: roster.filter((m) => weightOf(m.userId) === 0).length,
      partial: counted.filter((m) => weightOf(m.userId) < 1).length,
      participants: counted.length,
      openSlots: list.openSlots ?? detectedOpenSlots(stats, (list.slots ?? []) as SlotStat[]),
      average,
      metTarget:
        list.expectedPerMember !== null
          ? perMember.filter((v) => v >= (list.expectedPerMember ?? 0)).length
          : null,
    };
  };

  return {
    year,
    roster,
    members,
    averages,
    eventLists: lists.filter((l) => l.kind === "EVENT").map(listRow),
    weeklyLists: lists.filter((l) => l.kind === "WEEKLY").map(listRow),
  };
}
