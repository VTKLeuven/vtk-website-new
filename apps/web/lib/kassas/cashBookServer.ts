import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";
import { pick, type Locale } from "@vtk/i18n";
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
