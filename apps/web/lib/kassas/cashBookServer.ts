import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";
import { pick, type Locale } from "@vtk/i18n";
import { YEARLY_EVENT_CHOICE, YEARLY_EVENT_LABEL, type CashRegisterStatus } from "./kassa";
import {
  cashBookStart,
  DEFAULT_CASH_BOOK_CONFIG,
  entryLine,
  parseCashBookConfig,
  permanentLines,
  registerLine,
  type CashBookCode,
  type CashBookConfig,
  type CashBookLine,
  type CashBookStart,
} from "./cashBook";

/**
 * Het kasboek van Beheer lezen: de eigen regels uit `CashBookEntry`, en wat de
 * kassa's opbrachten uit de tellingen zelf. Die laatste worden nooit in het
 * kasboek gekopieerd: een rechtgezette telling zet zo meteen ook het kasboek
 * recht, en niets telt twee keer. Het scherm en de Excel lezen allebei hier.
 */

export const CASH_BOOK_CONFIG_KEY = "cashBook.config";

export async function getCashBookConfig(): Promise<CashBookConfig> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: CASH_BOOK_CONFIG_KEY } });
    return parseCashBookConfig(row?.value);
  } catch {
    return DEFAULT_CASH_BOOK_CONFIG;
  }
}

/** De startdag van het kasboek, of `null` zonder: dan telt alles. */
export async function getCashBookStartDate(): Promise<Date | null> {
  return cashBookStart(await getCashBookConfig()).date;
}

/**
 * De kassa's die "Kasboek" tonen, als filter: dezelfde regel als
 * `shownCashRegisterStatus` in `lib/kassas/cashBook.ts`, maar in de database,
 * zodat het overzicht er een tab met een aantal van kan maken. Vanaf de
 * startdag: doorgegeven (of met de hand op kasboek), geteld en met een code.
 * Daarvoor: wat Beheer met de hand op kasboek zette.
 */
function shownBookedWhere(startDate: Date | null): Prisma.CashRegisterWhereInput {
  const automatic: Prisma.CashRegisterWhereInput = {
    status: { in: ["PASSED_ON", "BOOKED"] },
    endCounts: { not: Prisma.DbNull },
    accountingCodeId: { not: null },
    ...(startDate ? { date: { gte: startDate } } : {}),
  };
  return startDate ? { OR: [automatic, { status: "BOOKED", date: { lt: startDate } }] } : automatic;
}

/** De kassa's die `status` tonen, als filter voor het overzicht (`?status=`). */
export function shownStatusWhere(status: CashRegisterStatus, startDate: Date | null): Prisma.CashRegisterWhereInput {
  if (status === "BOOKED") return shownBookedWhere(startDate);
  if (status === "PASSED_ON") {
    return { AND: [{ status: { in: ["PASSED_ON", "BOOKED"] } }, { NOT: shownBookedWhere(startDate) }] };
  }
  return { status };
}

/**
 * Het aantal kassa's per getoonde status binnen `scope`: wat in de database
 * staat, met "Doorgegeven" en "Kasboek" herverdeeld zoals ze getoond worden.
 */
export async function shownStatusCounts(
  scope: Prisma.CashRegisterWhereInput,
  startDate: Date | null,
): Promise<Map<CashRegisterStatus, number>> {
  const [stored, booked] = await Promise.all([
    prisma.cashRegister.groupBy({ by: ["status"], where: scope, _count: { _all: true } }),
    prisma.cashRegister.count({ where: { AND: [scope, shownBookedWhere(startDate)] } }),
  ]);
  const counts = new Map<CashRegisterStatus, number>(stored.map((row) => [row.status, row._count._all]));
  const passedOrBooked = (counts.get("PASSED_ON") ?? 0) + (counts.get("BOOKED") ?? 0);
  counts.set("BOOKED", booked);
  counts.set("PASSED_ON", passedOrBooked - booked);
  return counts;
}

const CODE_SELECT = { select: { code: true, name: true } } as const;

export type LoadedCashBook = {
  /** Alle regels tot en met `until`, ook die voor de startdag; `ledger()` laat die weg. */
  lines: CashBookLine[];
  start: CashBookStart;
  config: CashBookConfig;
  /** Eigen regels van voor de startdag: ze tellen niet mee, en het scherm zegt dat. */
  entriesBeforeStart: number;
};

/**
 * Alle regels van het kasboek tot en met `until` (een `@db.Date`). De tellingen
 * van een vaste kassa komen er allemaal in, ook van voor de startdag: de winst
 * van een telling loopt vanaf de telling ervoor. `ledger()` en `cashBookMonths()`
 * laten weg wat voor de startdag ligt.
 *
 * `locale` kiest de taal van de omschrijving van een kassaregel; de Excel voor
 * de boekhouders vraagt altijd Nederlands.
 */
export async function loadCashBook({ until, locale }: { until: Date; locale: Locale }): Promise<LoadedCashBook> {
  const nl = locale === "nl";
  const config = await getCashBookConfig();
  const start = cashBookStart(config);
  const range = { ...(start.date ? { gte: start.date } : {}), lte: until };

  const [entries, registers, permanent, entriesBeforeStart] = await Promise.all([
    prisma.cashBookEntry.findMany({
      where: { date: range },
      include: { accountingCode: CODE_SELECT, createdBy: { select: { name: true } } },
    }),
    prisma.cashRegister.findMany({
      // Een kassa die nog niet geteld is, heeft geen `endCounts` en zet niets in het kasboek.
      where: { date: range, status: { not: "REQUESTED" }, endCounts: { not: Prisma.DbNull } },
      select: {
        id: true,
        date: true,
        createdAt: true,
        activity: true,
        groupId: true,
        postLabel: true,
        startCounts: true,
        endCounts: true,
        accountingCode: CODE_SELECT,
      },
    }),
    prisma.permanentCashEntry.findMany({
      where: { date: { lte: until } },
      include: { group: { select: { id: true, nameNl: true, nameEn: true } } },
    }),
    start.date ? prisma.cashBookEntry.count({ where: { date: { lt: start.date } } }) : Promise.resolve(0),
  ]);

  // De code van elke vaste kassa staat in de instellingen, op id.
  const codeIds = [...new Set(Object.values(config.permanentCodes))];
  const codes = codeIds.length
    ? await prisma.accountingCode.findMany({ where: { id: { in: codeIds } }, select: { id: true, code: true, name: true } })
    : [];
  const codeById = new Map<string, CashBookCode>(codes.map((code) => [code.id, { code: code.code, name: code.name }]));

  const byGroup = new Map<string, typeof permanent>();
  for (const entry of permanent) byGroup.set(entry.groupId, [...(byGroup.get(entry.groupId) ?? []), entry]);

  const lines: CashBookLine[] = [
    ...entries.map(entryLine),
    ...registers.flatMap((register) => {
      const line = registerLine(register, nl);
      return line ? [line] : [];
    }),
    ...[...byGroup.values()].flatMap((groupEntries) => {
      const group = groupEntries[0].group;
      const codeId = config.permanentCodes[group.id];
      return permanentLines(
        groupEntries,
        {
          groupId: group.id,
          name: pick(group.nameNl, group.nameEn, locale),
          code: (codeId && codeById.get(codeId)) || null,
        },
        nl,
      );
    }),
  ];

  return { lines, start, config, entriesBeforeStart };
}

/** Een post om het kasboek op te filteren: een `Group.id` of Jaarwerking. */
export type CashBookPostChoice = { value: string; label: string };

/**
 * De posten waarop het kasboek kan filteren (`?post=`): elke post die ooit een
 * kassa aanvroeg of een vaste kassa heeft, en Jaarwerking, zoals de filter op
 * het overzicht van de kassa's. Een post zonder kassa zou altijd een lege lijst
 * geven: eigen regels van Beheer hebben geen post.
 */
export async function cashBookPostChoices(locale: Locale): Promise<CashBookPostChoice[]> {
  const groups = await prisma.group.findMany({
    where: { OR: [{ cashRegisters: { some: {} } }, { permanentCashEntries: { some: {} } }] },
    orderBy: [{ type: "asc" }, { orderInPraesidium: "asc" }, { nameNl: "asc" }],
    select: { id: true, nameNl: true, nameEn: true },
  });
  return [
    // In het Engels zoals op het overzicht van de kassa's; de Excel vraagt altijd Nederlands.
    { value: YEARLY_EVENT_CHOICE, label: locale === "nl" ? YEARLY_EVENT_LABEL : "Yearly event (jaarwerking)" },
    ...groups.map((group) => ({ value: group.id, label: pick(group.nameNl, group.nameEn, locale) })),
  ];
}
