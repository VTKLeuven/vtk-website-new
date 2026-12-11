import "server-only";

import { prisma } from "@vtk/db";
import { Prisma, type IncomeSource } from "@prisma/client";
import { brusselsYMD, parseYMD, shiftYMD, ymdKey } from "@/lib/brussels";
import {
  matchBankLines,
  nextBankingDay,
  normaliseAccount,
  paidPayouts,
  parseBankStatement,
  payoutGroups,
  PAYCONIQ_DEFAULT_CUTOFF_MINUTES,
  payconiqBankDay,
  payconiqDays,
  payoutKey,
  reconcileAccounts,
  type AccountRecon,
  type BankProvider,
  type PayoutShare,
  type PayconiqChannelInfo,
  type PayconiqDayGroup,
  type PayconiqDayPayout,
  type ReconLine,
  type ReconRow,
  type SumUpDayPayout,
  type UnmatchedReason,
} from "./bank";
import { accountOn } from "./overview";
import { displayAccount } from "./labels";
import { MOLLIE_CHANNEL, sumUpDayPayoutDay } from "./parse";

/**
 * De bankafschriften van /admin/inkomsten: opladen, de lijst, verwijderen, en
 * wat het overzicht ervan toont (per uitbetaling, en per rekening tegen de
 * bank). Wat bewaard wordt, staat in `bank.ts`: enkel de regels van providers.
 * Zie docs/inkomsten.md, "Bankafschriften".
 */

const CHUNK = 1000;
/** Zoveel dagen voor en na een periode leest de afstemming nog: een verkoop van eind juni staat begin juli op de bank. */
const EDGE_DAYS = 14;

function dateOf(ymd: string): Date {
  return new Date(`${ymd}T00:00:00Z`);
}
function ymdOf(value: Date): string {
  return value.toISOString().slice(0, 10);
}
function shiftDay(ymd: string, days: number): string {
  return ymdKey(shiftYMD(parseYMD(ymd)!, days));
}


export type BankChannelAccountInfo = {
  id: string;
  source: IncomeSource;
  identifier: string;
  /** SumUp: het kanaal waarmee SumUp dit kanaal samen uitbetaalt (`payoutGroups`). */
  payoutWithId: string | null;
  accounts: ReadonlyArray<{ from: Date; bankAccount: string }>;
  /** Payconiq: het sluitingsuur in minuten na 00:00 UTC; null = de standaard van Payconiq. */
  payoutCutoffMinutes: number | null;
};

/** Wat `BankChannelAccountInfo` nodig heeft, als Prisma-select. */
export const BANK_CHANNEL_SELECT = {
  id: true,
  source: true,
  identifier: true,
  payoutWithId: true,
  payoutCutoffMinutes: true,
  accounts: { select: { from: true, bankAccount: true } },
} as const;

/**
 * De dag van Payconiq van een transactie `t`, in SQL: de dag in UTC van het
 * moment min het sluitingsuur van haar kanaal (`payconiqPayoutDay`). Een kanaal
 * zonder eigen uur krijgt de standaard van Payconiq.
 */
function payconiqDaySql(channels: readonly BankChannelAccountInfo[]): Prisma.Sql {
  const custom = channels.filter(
    (channel) =>
      channel.source === "PAYCONIQ" &&
      channel.payoutCutoffMinutes !== null &&
      channel.payoutCutoffMinutes !== PAYCONIQ_DEFAULT_CUTOFF_MINUTES,
  );
  const minutes = custom.length
    ? Prisma.sql`CASE t."channelId" ${Prisma.join(
        custom.map((channel) => Prisma.sql`WHEN ${channel.id} THEN ${channel.payoutCutoffMinutes}::int`),
        " ",
      )} ELSE ${PAYCONIQ_DEFAULT_CUTOFF_MINUTES}::int END`
    : Prisma.sql`${PAYCONIQ_DEFAULT_CUTOFF_MINUTES}::int`;
  return Prisma.sql`to_char(((t."occurredAt" AT TIME ZONE 'UTC') - (${minutes}) * interval '1 minute')::date, 'YYYY-MM-DD')`;
}

/** De rekeningen van de kanalen in Instellingen, genormaliseerd. */
async function knownAccounts(channels?: readonly BankChannelAccountInfo[]): Promise<Set<string>> {
  if (channels) {
    const set = new Set<string>();
    for (const channel of channels) {
      for (const entry of channel.accounts) set.add(normaliseAccount(entry.bankAccount));
    }
    return set;
  }
  const rows = await prisma.incomeChannelAccount.findMany({ distinct: ["bankAccount"], select: { bankAccount: true } });
  return new Set(rows.map((row) => normaliseAccount(row.bankAccount)));
}

/**
 * De uitbetalingen die de site kent, op `payoutKey`: de referenties op de
 * transacties (SumUp, Payconiq, Europabank, Mollie) en de uitbetalingen uit de
 * exports (`IncomePayout`). Daarnaast de SumUp-uitbetalingen zonder nummer,
 * die een afschrift enkel op bedrag en dag terugvindt.
 */
async function knownPayouts(channels?: readonly BankChannelAccountInfo[]): Promise<{
  known: Map<string, string>;
  sumUpDayPayouts: SumUpDayPayout[];
  payconiqDayPayouts: PayconiqDayPayout[];
}> {
  const [fromRows, fromPayouts, dayPayouts, payconiqDayPayouts] = await Promise.all([
    prisma.incomeTransaction.findMany({
      where: { payoutReference: { not: null }, source: { not: "TRANSFER" } },
      distinct: ["source", "payoutReference"],
      select: { source: true, payoutReference: true },
    }),
    prisma.incomePayout.findMany({ where: { source: { not: "TRANSFER" } }, select: { source: true, reference: true } }),
    loadSumUpDayPayouts(channels),
    loadPayconiqDayPayouts(channels),
  ]);
  const known = new Map<string, string>();
  for (const row of fromRows) known.set(payoutKey(row.source as BankProvider, row.payoutReference!), row.payoutReference!);
  for (const row of fromPayouts) known.set(payoutKey(row.source as BankProvider, row.reference), row.reference);
  return { known, sumUpDayPayouts: dayPayouts, payconiqDayPayouts };
}

/** De kanalen van Payconiq zoals `payconiqDays` ze nodig heeft. */
function payconiqChannelInfo(channels: readonly BankChannelAccountInfo[]): PayconiqChannelInfo[] {
  return channels
    .filter((channel) => channel.source === "PAYCONIQ")
    .map((channel) => ({
      id: channel.id,
      cutoffMinutes: channel.payoutCutoffMinutes ?? PAYCONIQ_DEFAULT_CUTOFF_MINUTES,
      accounts: channel.accounts.map((entry) => ({ from: ymdOf(entry.from), bankAccount: entry.bankAccount })),
    }));
}

/**
 * De Payconiq-uitbetalingen zonder payoutId, zoals Payconiq ze bundelt: per
 * rekening, sluitingsuur, dag van Payconiq en Bulk ID, met de som van hun
 * regels (`payconiqDays`). `matchBankLines` zoekt ze op bedrag en dag. Ook de
 * transacties met een payoutId komen mee: een dag die er een heeft, rekent de
 * site niet uit.
 */
async function loadPayconiqDayPayouts(preloadedChannels?: readonly BankChannelAccountInfo[]): Promise<PayconiqDayPayout[]> {
  const all = preloadedChannels ?? (await prisma.incomeChannel.findMany({ where: { source: "PAYCONIQ" }, select: BANK_CHANNEL_SELECT }));
  const channels = all.filter((channel) => channel.source === "PAYCONIQ");
  if (channels.length === 0) return [];
  const groups = await prisma.$queryRaw<Array<Omit<PayconiqDayGroup, "amountCents"> & { amountCents: bigint }>>`
    SELECT
      t."channelId",
      t."bulkId",
      ${payconiqDaySql(channels)} AS "day",
      t."payoutReference",
      COALESCE(SUM(t."amountCents"), 0)::bigint AS "amountCents"
    FROM "IncomeTransaction" t
    WHERE t."source" = 'PAYCONIQ'
      AND t."channelId" IN (${Prisma.join(channels.map((channel) => channel.id))})
    GROUP BY 1, 2, 3, 4
  `;
  return payconiqDays(
    groups.map((group) => ({ ...group, amountCents: Number(group.amountCents) })),
    payconiqChannelInfo(channels),
  ).payouts;
}

/**
 * De SumUp-uitbetalingen zonder nummer (account plus dag, uit de
 * tussenlijst van 1 december 2026), met de som van hun regels, de rekening
 * van hun kanaal op die dag en de groep van kanalen die SumUp samen uitbetaalt
 * (Instellingen): wat `matchBankLines` op bedrag en dag zoekt.
 */
async function loadSumUpDayPayouts(preloadedChannels?: readonly BankChannelAccountInfo[]): Promise<SumUpDayPayout[]> {
  const groups = await prisma.incomeTransaction.groupBy({
    by: ["payoutReference", "channelId"],
    where: { source: "SUMUP", payoutReference: { not: null } },
    _sum: { amountCents: true },
  });
  const days = groups.flatMap((group) => {
    const reference = group.payoutReference;
    const paidOn = reference ? sumUpDayPayoutDay(reference) : null;
    return reference && paidOn ? [{ reference, paidOn, channelId: group.channelId, amountCents: group._sum.amountCents ?? 0 }] : [];
  });
  if (days.length === 0) return [];
  // Elk SumUp-kanaal, ook zonder uitbetaling van een dag: een koppeling kan via een ander kanaal lopen.
  const channels = preloadedChannels
    ? preloadedChannels.filter((channel) => channel.source === "SUMUP")
    : await prisma.incomeChannel.findMany({
        where: { source: "SUMUP" },
        select: { id: true, payoutWithId: true, accounts: { select: { from: true, bankAccount: true } } },
      });
  const accountsOf = new Map(
    channels.map((channel) => [channel.id, channel.accounts.map((entry) => ({ from: ymdOf(entry.from), bankAccount: normaliseAccount(entry.bankAccount) }))]),
  );
  const groupOf = payoutGroups(channels);
  // Een uitbetaling hoort bij één account, dus bij één kanaal; per referentie samen voor de zekerheid.
  const byReference = new Map<string, SumUpDayPayout>();
  for (const day of days) {
    const account = day.channelId ? accountOn(accountsOf.get(day.channelId) ?? [], day.paidOn) : null;
    const known = byReference.get(day.reference);
    if (known) {
      known.amountCents += day.amountCents;
      known.account = known.account ?? account;
      known.group = known.group ?? (day.channelId ? (groupOf.get(day.channelId) ?? null) : null);
    } else {
      byReference.set(day.reference, {
        payoutKey: payoutKey("SUMUP", day.reference),
        reference: day.reference,
        paidOn: day.paidOn,
        amountCents: day.amountCents,
        account,
        group: day.channelId ? (groupOf.get(day.channelId) ?? null) : null,
      });
    }
  }
  return [...byReference.values()];
}

// -----------------------------------------------------------------------------
// Opladen
// -----------------------------------------------------------------------------

export type BankImportSummary = {
  fileName: string;
  /** Genormaliseerd. */
  account: string;
  /** Of een kanaal in Instellingen deze rekening heeft. */
  knownAccount: boolean;
  coveredFrom: string;
  coveredTo: string;
  /** Regels in het bestand, ook die van leden (die niet bewaard worden). */
  lineCount: number;
  /** Regels van providers. */
  providerLines: number;
  /** Regels van providers die geen ander afschrift al had. */
  created: number;
  /** Regels van providers die al in een ander afschrift stonden. */
  duplicates: number;
  /** Bestaande Payconiq-regels zonder dag die hun dag uit de mededeling ingevuld krijgen. */
  updated: number;
  /** Regels van providers met een uitbetaling op de site. */
  matched: number;
  /** Dagen die nog geen afschrift van deze rekening dekte. */
  newCoverage: boolean;
};

export type BankImportOutcome =
  | { ok: true; summary: BankImportSummary; statementId: string | null }
  | { ok: false; error: "EMPTY" | "BAD_ROW" | "MIXED_ACCOUNTS"; detail?: string };

/**
 * Een afschrift lezen en, zonder `dryRun`, bewaren: het afschrift en zijn
 * regels van providers, in één transactie. `seen` draagt de sleutels van
 * eerdere bestanden uit dezelfde keuze mee, zoals bij de exports.
 */
export async function importBankStatement(
  text: string,
  fileName: string,
  options: { dryRun: boolean; userId: string | null; seen?: Set<string> },
): Promise<BankImportOutcome> {
  const parsed = parseBankStatement(text, fileName);
  if (!parsed.ok) return parsed;
  const { account } = parsed;

  const existing = new Set<string>();
  /** Regels die er al staan zonder de dag uit de mededeling (opgeladen voor die bewaard werd). */
  const withoutDay = new Set<string>();
  const keys = parsed.lines.map((line) => line.externalKey);
  for (let i = 0; i < keys.length; i += CHUNK) {
    const found = await prisma.incomeBankLine.findMany({
      where: { account, externalKey: { in: keys.slice(i, i + CHUNK) } },
      select: { externalKey: true, provider: true, payoutDay: true },
    });
    for (const row of found) {
      existing.add(row.externalKey);
      if (row.provider === "PAYCONIQ" && !row.payoutDay) withoutDay.add(row.externalKey);
    }
  }
  const isNew = (key: string) => !existing.has(key) && !options.seen?.has(`bank:${account}:${key}`);
  const created = parsed.lines.filter((line) => isNew(line.externalKey)).length;
  const toUpdate = new Map<string, { payoutDay: string; bulkId: string | null }>();
  for (const line of parsed.lines) {
    if (!line.payoutDay || !withoutDay.has(line.externalKey)) continue;
    if (options.seen?.has(`bank-day:${account}:${line.externalKey}`)) continue;
    if (!toUpdate.has(line.externalKey)) toUpdate.set(line.externalKey, { payoutDay: line.payoutDay, bulkId: line.bulkId });
  }
  const updated = toUpdate.size;
  const covering = await prisma.incomeBankStatement.findFirst({
    where: { account, coveredFrom: { lte: dateOf(parsed.coveredFrom) }, coveredTo: { gte: dateOf(parsed.coveredTo) } },
    select: { id: true },
  });
  const seenCoverage = options.seen?.has(`bank:${account}:${parsed.coveredFrom}:${parsed.coveredTo}`) ?? false;
  for (const line of parsed.lines) options.seen?.add(`bank:${account}:${line.externalKey}`);
  for (const key of toUpdate.keys()) options.seen?.add(`bank-day:${account}:${key}`);
  options.seen?.add(`bank:${account}:${parsed.coveredFrom}:${parsed.coveredTo}`);

  const [accounts, { known, sumUpDayPayouts, payconiqDayPayouts }] = await Promise.all([knownAccounts(), knownPayouts()]);
  const matches = matchBankLines(
    parsed.lines.map((line) => ({ ...line, account })),
    known,
    sumUpDayPayouts,
    payconiqDayPayouts,
  );
  const summary: BankImportSummary = {
    fileName,
    account,
    knownAccount: accounts.has(account),
    coveredFrom: parsed.coveredFrom,
    coveredTo: parsed.coveredTo,
    lineCount: parsed.lineCount,
    providerLines: parsed.lines.length,
    created,
    duplicates: parsed.lines.length - created,
    updated,
    matched: matches.filter((match) => match.payoutKey !== null).length,
    newCoverage: !covering && !seenCoverage,
  };
  if (options.dryRun) return { ok: true, summary, statementId: null };

  // Enkel de dag in de mededeling invullen op regels die al in een bestaand
  // afschrift staan: geen dubbel afschrift erbij in de lijst.
  if (created === 0 && !summary.newCoverage && updated > 0) {
    await prisma.$transaction(async (tx) => {
      for (const [externalKey, { payoutDay, bulkId }] of toUpdate) {
        await tx.incomeBankLine.updateMany({
          where: { account, externalKey, payoutDay: null },
          data: { payoutDay: dateOf(payoutDay), bulkId },
        });
      }
    });
    return { ok: true, summary, statementId: null };
  }

  const statement = await prisma.$transaction(async (tx) => {
    const row = await tx.incomeBankStatement.create({
      data: {
        account,
        fileName: fileName.slice(0, 200),
        coveredFrom: dateOf(parsed.coveredFrom),
        coveredTo: dateOf(parsed.coveredTo),
        lineCount: parsed.lineCount,
        providerCount: parsed.lines.length,
        importedById: options.userId,
      },
      select: { id: true },
    });
    for (let i = 0; i < parsed.lines.length; i += CHUNK) {
      await tx.incomeBankLine.createMany({
        data: parsed.lines.slice(i, i + CHUNK).map((line) => ({
          statementId: row.id,
          account,
          bookedOn: dateOf(line.bookedOn),
          amountCents: line.amountCents,
          provider: line.provider,
          reference: line.reference,
          payoutDay: line.payoutDay ? dateOf(line.payoutDay) : null,
          bulkId: line.bulkId,
          externalKey: line.externalKey,
        })),
      });
    }
    // Dezelfde regel uit een afschrift van vóór de dag in de mededeling krijgt
    // die er nu bij: anders koppelt hij enkel op de geschatte bankdag.
    for (const [externalKey, { payoutDay, bulkId }] of toUpdate) {
      await tx.incomeBankLine.updateMany({
        where: { account, externalKey, payoutDay: null },
        data: { payoutDay: dateOf(payoutDay), bulkId },
      });
    }
    return row;
  });
  return { ok: true, summary, statementId: statement.id };
}

export type BankStatementItem = {
  id: string;
  account: string;
  fileName: string;
  coveredFrom: string;
  coveredTo: string;
  lineCount: number;
  providerCount: number;
  matched: number;
  knownAccount: boolean;
  createdAt: Date;
  importedBy: string | null;
};

/** De opgeladen afschriften, de laatste eerst, met hoeveel van hun regels een uitbetaling vonden. */
export async function listBankStatements(): Promise<BankStatementItem[]> {
  const statements = await prisma.incomeBankStatement.findMany({
    orderBy: [{ coveredTo: "desc" }, { account: "asc" }],
    take: 100,
    select: {
      id: true,
      account: true,
      fileName: true,
      coveredFrom: true,
      coveredTo: true,
      lineCount: true,
      providerCount: true,
      createdAt: true,
      importedBy: { select: { name: true } },
      lines: { select: { provider: true, reference: true, bookedOn: true, amountCents: true, payoutDay: true, bulkId: true } },
    },
  });
  if (statements.length === 0) return [];
  const [accounts, { known, sumUpDayPayouts, payconiqDayPayouts }] = await Promise.all([knownAccounts(), knownPayouts()]);
  return statements.map((statement) => ({
    id: statement.id,
    account: statement.account,
    fileName: statement.fileName,
    coveredFrom: ymdOf(statement.coveredFrom),
    coveredTo: ymdOf(statement.coveredTo),
    lineCount: statement.lineCount,
    providerCount: statement.providerCount,
    matched: matchBankLines(
      statement.lines.map((line) => ({
        provider: line.provider as BankProvider,
        reference: line.reference,
        bookedOn: ymdOf(line.bookedOn),
        amountCents: line.amountCents,
        payoutDay: line.payoutDay ? ymdOf(line.payoutDay) : null,
        bulkId: line.bulkId,
        account: statement.account,
      })),
      known,
      sumUpDayPayouts,
      payconiqDayPayouts,
    ).filter((match) => match.payoutKey !== null).length,
    knownAccount: accounts.has(statement.account),
    createdAt: statement.createdAt,
    importedBy: statement.importedBy?.name ?? null,
  }));
}

/**
 * Een afschrift verwijderen, met zijn regels. Mag ook in een afgesloten
 * periode: het verandert geen transactie, geen code en geen maand.
 */
export async function deleteBankStatement(id: string): Promise<{ ok: true; account: string; coveredFrom: string; coveredTo: string; lines: number } | { ok: false }> {
  const statement = await prisma.incomeBankStatement.findUnique({
    where: { id },
    select: { account: true, coveredFrom: true, coveredTo: true, providerCount: true },
  });
  if (!statement) return { ok: false };
  await prisma.incomeBankStatement.delete({ where: { id } });
  return {
    ok: true,
    account: statement.account,
    coveredFrom: ymdOf(statement.coveredFrom),
    coveredTo: ymdOf(statement.coveredTo),
    lines: statement.providerCount,
  };
}

// -----------------------------------------------------------------------------
// Wat het overzicht toont
// -----------------------------------------------------------------------------

/** Een regel van een provider, zonder dubbels, met haar koppeling. */
export type BankLineView = {
  account: string;
  bookedOn: string;
  amountCents: number;
  provider: BankProvider;
  reference: string | null;
  payoutKey: string | null;
  reason: UnmatchedReason | null;
  /** Wat de regel betaalt (`paidPayouts`): leeg zonder koppeling, meer dan één bij kanalen die SumUp samen uitbetaalt. */
  shares: PayoutShare[];
};

/** De regels van providers van `from` tot en met `to` ("2026-07-01"), elke regel één keer. */
export async function loadBankLines(
  from: string,
  to: string,
  options?: { channels?: readonly BankChannelAccountInfo[] },
): Promise<BankLineView[]> {
  const rows = await prisma.incomeBankLine.findMany({
    where: { bookedOn: { gte: dateOf(from), lte: dateOf(to) } },
    orderBy: [{ bookedOn: "asc" }, { createdAt: "asc" }],
    select: {
      account: true,
      bookedOn: true,
      amountCents: true,
      provider: true,
      reference: true,
      payoutDay: true,
      bulkId: true,
      externalKey: true,
    },
  });
  const unique = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const key = `${row.account}|${row.externalKey}`;
    if (!unique.has(key)) unique.set(key, row);
  }
  if (unique.size === 0) return [];
  const { known, sumUpDayPayouts, payconiqDayPayouts } = await knownPayouts(options?.channels);
  const uniqueRows = [...unique.values()];
  const matches = matchBankLines(
    uniqueRows.map((row) => ({
      provider: row.provider as BankProvider,
      reference: row.reference,
      bookedOn: ymdOf(row.bookedOn),
      amountCents: row.amountCents,
      payoutDay: row.payoutDay ? ymdOf(row.payoutDay) : null,
      bulkId: row.bulkId,
      account: row.account,
    })),
    known,
    sumUpDayPayouts,
    payconiqDayPayouts,
  );
  return uniqueRows.map((row, index) => {
    const provider = row.provider as BankProvider;
    const match = matches[index];
    return {
      account: row.account,
      bookedOn: ymdOf(row.bookedOn),
      amountCents: row.amountCents,
      provider,
      reference: row.reference,
      payoutKey: match.payoutKey,
      reason: match.payoutKey === null ? match.reason : null,
      shares: paidPayouts(match, row.amountCents),
    };
  });
}

/** Per rekening de dagen die de afschriften dekken. */
export async function loadBankCoverage(): Promise<Map<string, Array<{ from: string; to: string }>>> {
  const statements = await prisma.incomeBankStatement.findMany({ select: { account: true, coveredFrom: true, coveredTo: true } });
  const coverage = new Map<string, Array<{ from: string; to: string }>>();
  for (const statement of statements) {
    const ranges = coverage.get(statement.account) ?? [];
    ranges.push({ from: ymdOf(statement.coveredFrom), to: ymdOf(statement.coveredTo) });
    coverage.set(statement.account, ranges);
  }
  return coverage;
}

/** Of een dag van een rekening door een afschrift gedekt is. */
export function coveredOn(coverage: ReadonlyMap<string, ReadonlyArray<{ from: string; to: string }>>, account: string | null, day: string): boolean {
  if (!account) return false;
  return (coverage.get(account) ?? []).some((range) => range.from <= day && day <= range.to);
}

export type BankUnmatchedLine = { account: string; bookedOn: string; amountCents: number; provider: BankProvider; reference: string | null; reason: UnmatchedReason };

export type BankOverview = {
  accounts: Array<AccountRecon & { display: string; known: boolean }>;
  /** Regels van providers in de periode zonder uitbetaling op de site. */
  unmatched: BankUnmatchedLine[];
};

type BankReconSqlRow = {
  source: IncomeSource;
  channelId: string | null;
  payoutReference: string | null;
  saleDay: string;
  /** Payconiq: de dag van Payconiq (`payconiqPayoutDay`); anders null. */
  payoutDay: string | null;
  /** Payconiq: de Bulk ID, die apart uitbetaald wordt. */
  bulkId: string | null;
  count: number;
  amountCents: bigint;
};

/**
 * Per rekening de afstemming met de afschriften (`reconcileAccounts`), en de
 * regels zonder uitbetaling. Null als er nog geen enkel afschrift is. Leest
 * enkel: niets hier verandert wat meetelt.
 */
export async function loadBankOverview(
  fromMonth: string,
  toMonth: string,
  preloaded?: {
    lines?: readonly BankLineView[];
    coverage?: Map<string, Array<{ from: string; to: string }>>;
    channels?: readonly BankChannelAccountInfo[];
  },
): Promise<BankOverview | null> {
  if (preloaded?.coverage) {
    if (preloaded.coverage.size === 0) return null;
  } else {
    const any = await prisma.incomeBankStatement.findFirst({ select: { id: true } });
    if (!any) return null;
  }
  const from = `${fromMonth}-01`;
  const [toYear, toM] = toMonth.split("-").map(Number);
  const to = ymdKey({ year: toYear, month: toM, day: new Date(Date.UTC(toYear, toM, 0)).getUTCDate() });
  const windowFrom = shiftDay(from, -EDGE_DAYS);
  const windowTo = shiftDay(to, EDGE_DAYS);

  const channels: readonly BankChannelAccountInfo[] =
    preloaded?.channels ?? (await prisma.incomeChannel.findMany({ select: BANK_CHANNEL_SELECT }));
  const [lines, coverage, rows, payouts] = await Promise.all([
    preloaded?.lines
      ? Promise.resolve(preloaded.lines.filter((line) => windowFrom <= line.bookedOn && line.bookedOn <= windowTo))
      : loadBankLines(windowFrom, windowTo, { channels }),
    preloaded?.coverage ? Promise.resolve(preloaded.coverage) : loadBankCoverage(),
    // Payconiq ook per dag van Payconiq en Bulk ID: zo krijgt een regel zonder
    // payoutId de berekende uitbetaling, en de bankdag van haar regel. Tot twee
    // dagen na `to`: een kanaal met een sluitingsuur na 00:00 UTC sluit de dag
    // van `to` pas op `to + 1` af, en een betaling met payoutId daarvoor hoort
    // nog bij dezelfde uitbetaling.
    prisma.$queryRaw<BankReconSqlRow[]>`
      SELECT
        t."source",
        t."channelId",
        t."payoutReference",
        to_char((t."occurredAt" AT TIME ZONE 'Europe/Brussels')::date, 'YYYY-MM-DD') AS "saleDay",
        CASE WHEN t."source" = 'PAYCONIQ' THEN ${payconiqDaySql(channels)} END AS "payoutDay",
        CASE WHEN t."source" = 'PAYCONIQ' THEN t."bulkId" END AS "bulkId",
        COUNT(*)::int AS count,
        COALESCE(SUM(t."amountCents"), 0)::bigint AS "amountCents"
      FROM "IncomeTransaction" t
      WHERE t."source" IN ('SUMUP', 'PAYCONIQ', 'EUROPABANK', 'TRANSFER')
        AND t."occurredAt" >= ${dateOf(windowFrom)}
        AND t."occurredAt" < ${dateOf(shiftDay(to, 2))}
      GROUP BY 1, 2, 3, 4, 5, 6
    `,
    prisma.incomePayout.findMany({
      where: { paidOn: { gte: dateOf(windowFrom), lte: dateOf(windowTo) }, source: { in: ["MOLLIE", "SUMUP", "EUROPABANK"] } },
      select: { source: true, reference: true, paidOn: true, amountCents: true },
    }),
  ]);
  const accounts = await knownAccounts(channels);
  const accountsOf = new Map(
    channels.map((channel) => [channel.id, channel.accounts.map((entry) => ({ from: ymdOf(entry.from), bankAccount: normaliseAccount(entry.bankAccount) }))]),
  );
  const mollie = channels.find((channel) => channel.source === "MOLLIE" && channel.identifier === MOLLIE_CHANNEL) ?? channels.find((channel) => channel.source === "MOLLIE");
  const mollieAccounts = mollie ? (accountsOf.get(mollie.id) ?? []) : [];
  const cutoffOf = new Map(channels.map((channel) => [channel.id, channel.payoutCutoffMinutes ?? PAYCONIQ_DEFAULT_CUTOFF_MINUTES]));
  // Dezelfde uitbetalingen als bij het koppelen (`payconiqDays`), op de
  // transacties van deze periode: een dag met een payoutId hoort bij die.
  const payconiq = payconiqDays(
    rows.flatMap((row) =>
      row.source === "PAYCONIQ" && row.channelId && row.payoutDay
        ? [{ channelId: row.channelId, bulkId: row.bulkId, day: row.payoutDay, payoutReference: row.payoutReference, amountCents: Number(row.amountCents) }]
        : [],
    ),
    payconiqChannelInfo(channels),
  );

  const reconRows: ReconRow[] = [];
  const byHand = new Map<string, number>();
  for (const row of rows) {
    const cents = Number(row.amountCents);
    // Payconiq betaalt een dag in één keer uit, naar één rekening: die op haar dag van Payconiq.
    const accountDay = row.source === "PAYCONIQ" && row.payoutDay ? row.payoutDay : row.saleDay;
    const account = row.channelId ? accountOn(accountsOf.get(row.channelId) ?? [], accountDay) : null;
    if (row.source === "TRANSFER") {
      if (account && from <= row.saleDay && row.saleDay <= to) byHand.set(account, (byHand.get(account) ?? 0) + cents);
      continue;
    }
    const source = row.source as ReconRow["source"];
    let payout = row.payoutReference ? payoutKey(source, row.payoutReference) : null;
    if (!payout && source === "PAYCONIQ" && row.payoutDay && row.channelId) {
      payout = payconiq.payoutOf({ channelId: row.channelId, bulkId: row.bulkId, day: row.payoutDay });
    }
    reconRows.push({
      source,
      account,
      saleDay: row.saleDay,
      amountCents: cents,
      payout,
      bankDay:
        source === "PAYCONIQ" && row.payoutDay
          ? payconiqBankDay(row.payoutDay, cutoffOf.get(row.channelId ?? "") ?? PAYCONIQ_DEFAULT_CUTOFF_MINUTES)
          : undefined,
      count: row.count,
    });
  }
  const payoutDays = new Map<string, string>();
  const transfers = [];
  for (const payout of payouts) {
    const paidOn = ymdOf(payout.paidOn);
    const key = payoutKey(payout.source as BankProvider, payout.reference);
    if (payout.source === "MOLLIE") {
      if (payout.amountCents !== null) transfers.push({ account: accountOn(mollieAccounts, paidOn), paidOn, amountCents: payout.amountCents, payout: key });
    } else {
      payoutDays.set(key, paidOn);
    }
  }
  const reconLines: ReconLine[] = lines.map((line) => ({
    account: line.account,
    bookedOn: line.bookedOn,
    amountCents: line.amountCents,
    payout: line.payoutKey,
    alsoPays: line.shares.slice(1).map((share) => share.payoutKey),
  }));
  const recon = reconcileAccounts({ from, to, rows: reconRows, transfers, payoutDays, lines: reconLines, coverage, byHand });
  return {
    accounts: recon.map((entry) => ({ ...entry, display: displayAccount(entry.account), known: accounts.has(entry.account) })),
    unmatched: lines
      .filter((line) => !line.payoutKey && from <= line.bookedOn && line.bookedOn <= to)
      .map((line) => ({ account: line.account, bookedOn: line.bookedOn, amountCents: line.amountCents, provider: line.provider, reference: line.reference, reason: line.reason! })),
  };
}

/**
 * De dag waarop een uitbetaling op de bank verwacht wordt, als ze er nog niet
 * staat: de dag die de provider noemt, of de bankdag na haar laatste verkoop.
 */
export function expectedBankDay(paidOn: Date | null, lastAt: Date): { day: string; estimated: boolean } {
  if (paidOn) return { day: ymdOf(paidOn), estimated: false };
  return { day: nextBankingDay(ymdKey(brusselsYMD(lastAt))), estimated: true };
}
