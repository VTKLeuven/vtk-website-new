import "server-only";

import { prisma } from "@vtk/db";
import {
  acceptsAccountingCode,
  MEMBERSHIP_DEFAULT_ACCOUNTING_CODE,
  orderAccountingCodes,
  type AccountingCodeAccepts,
  type AccountingCodeOption,
} from "./codes";

/**
 * De boekhoudcode die een formulier koos (een `AccountingCodePicker`): `null`
 * voor geen code, `"missing"` voor een id die niet (meer) bestaat, en
 * `"wrong-kind"` voor een code die het formulier niet aanbiedt (een kostencode
 * waar een opbrengst hoort, of omgekeerd; zie `acceptsAccountingCode`).
 */
export async function readAccountingCodeField(
  formData: FormData,
  accepts: AccountingCodeAccepts,
  name = "accountingCodeId",
): Promise<{ id: string; label: string } | null | "missing" | "wrong-kind"> {
  const raw = formData.get(name);
  const id = typeof raw === "string" ? raw.trim().slice(0, 60) : "";
  if (!id) return null;
  const code = await prisma.accountingCode.findUnique({ where: { id }, select: { id: true, code: true, name: true } });
  if (!code) return "missing";
  if (!acceptsAccountingCode(accepts, code.code)) return "wrong-kind";
  return { id: code.id, label: `${code.code} ${code.name}` };
}

/**
 * Alle codes, in de volgorde van het rekeningstelsel: opbrengsten, kosten en
 * overige door elkaar. Een keuzelijst toont enkel wat ze aanbiedt (de prop
 * `accepts` van `AccountingCodePicker`), maar krijgt de hele lijst, zodat een
 * code van de andere soort die er al stond, zichtbaar blijft en niet stil
 * wegvalt bij het opslaan.
 */
export async function listAccountingCodes(): Promise<AccountingCodeOption[]> {
  const rows = await prisma.accountingCode.findMany({
    select: { id: true, code: true, name: true, parentId: true, sortOrder: true },
  });
  return orderAccountingCodes(rows);
}

/**
 * De code die met het lidgeld meegaat: de gekozen code uit `leden.config`, of
 * anders 730000 zolang die bestaat. Null wanneer geen van beide er (nog) is;
 * dan vertrekt de betaling zonder code, net als vroeger.
 */
export async function membershipAccountingCode(
  accountingCodeId: string | null,
): Promise<{ code: string; name: string } | null> {
  const select = { code: true, name: true } as const;
  const chosen = accountingCodeId
    ? await prisma.accountingCode.findUnique({ where: { id: accountingCodeId }, select })
    : null;
  return (
    chosen ??
    (await prisma.accountingCode.findUnique({
      where: { code: MEMBERSHIP_DEFAULT_ACCOUNTING_CODE },
      select,
    }))
  );
}
