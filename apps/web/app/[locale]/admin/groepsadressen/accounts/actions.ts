"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@vtk/db";
import { currentWorkingYear } from "@vtk/auth";
import { requirePermission } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { getGoogleConfig } from "@/lib/google/config";
import { applyAccountState, desiredAccountState } from "@/lib/google/accountState";
import { createAccounts } from "@/lib/google/provision";
import { pushMailGroupsForKiesploeg } from "@/lib/google/sync";
import type { ProvisionState } from "./state";
import { collectTargets, parseSourceKey } from "./targets";

/**
 * Accounts aanmaken. Zie `lib/google/provision.ts` voor het waarom.
 *
 * De uitkomst is meer dan "gelukt": er komen wachtwoorden uit die je één keer
 * te zien krijgt. Daarom een eigen state en geen `SaveForm`.
 */

export async function createGoogleAccountsAction(
  _prev: ProvisionState,
  formData: FormData,
): Promise<ProvisionState> {
  await requirePermission("googleAccounts.manage");

  const sourceKey = String(formData.get("bron") ?? "");
  const source = parseSourceKey(sourceKey);
  if (!source) return { status: "error", code: "INVALID_INPUT", nonce: Date.now() };

  const selected = new Set(formData.getAll("userId").map(String));
  if (selected.size === 0) return { status: "error", code: "NOTHING_SELECTED", nonce: Date.now() };

  const cfg = await getGoogleConfig();
  if (!cfg) return { status: "error", code: "NOT_CONFIGURED", nonce: Date.now() };

  // Het plan wordt hier opnieuw berekend en niet uit het formulier gelezen: een
  // adres dat de browser meestuurt, is een adres dat de browser kan wijzigen.
  let plan;
  try {
    plan = await collectTargets(cfg, source);
  } catch {
    return { status: "error", code: "GOOGLE_UNREACHABLE", nonce: Date.now() };
  }

  const rows = plan.rows
    .filter((row) => row.blocked === null && selected.has(row.userId))
    .map((row) => ({ userId: row.userId, email: row.email }));
  if (rows.length === 0) return { status: "error", code: "NOTHING_SELECTED", nonce: Date.now() };

  // Een kiesploegaccount komt meteen in de OU van de ploeg, waar Gmail uit
  // staat. Een ploeg zonder eigen OU (van voor december 2026) gebruikt nog de
  // beperkte OU uit de config, met de routing-regel die verzenden weigert.
  const kiesploegOu = plan.kiesploeg?.orgUnitPath ?? null;
  const orgUnitPath = plan.kiesploeg
    ? (kiesploegOu ?? cfg.restrictedOrgUnit ?? cfg.fullOrgUnit)
    : cfg.fullOrgUnit;
  const created = await createAccounts(cfg, rows, { orgUnitPath });

  // De staat meteen zetten in plaats van op de reconcile te wachten: wie net
  // een account kreeg, hoort niet vijf minuten lang te kunnen mailen.
  const year = currentWorkingYear();
  for (const account of created) {
    if (account.error || !account.password) continue;
    const member = plan.rows.find((row) => row.userId === account.userId);
    const hasPost =
      (await prisma.groupMembership.count({
        where: { userId: account.userId, year },
      })) > 0;
    // Dezelfde regel als de reconcile gebruikt, en niet een tweede kopie ervan:
    // twee implementaties van "wanneer mag iemand mailen" lopen gegarandeerd
    // uit elkaar.
    const desired =
      desiredAccountState({
        hasCurrentPost: hasPost,
        kiesploeg: plan.kiesploeg
          ? {
              sendFromAlias: false,
              tookOffice: plan.kiesploeg.workingYear <= year,
              keepAccount: false,
              ownOrgUnit: Boolean(kiesploegOu),
            }
          : null,
        // Een account dat we net aanmaken, schorsen we niet meteen.
        suspensionAllowed: false,
      }) ?? "FULL";
    // Het account staat al in de OU die we bij het aanmaken meegaven; dat is
    // dus zijn huidige staat, en dan doet `applyAccountState` niets dubbel.
    const current = plan.kiesploeg
      ? kiesploegOu
        ? "NO_GMAIL"
        : cfg.restrictedOrgUnit
          ? "RESTRICTED"
          : null
      : null;
    try {
      if (current === desired) {
        await prisma.user.update({ where: { id: account.userId }, data: { googleAccountState: desired } });
      } else {
        await applyAccountState(
          cfg,
          {
            userId: account.userId,
            name: account.name,
            googleEmail: account.email,
            current,
            forwardTo: member?.forwardTo ?? null,
            kiesploegOrgUnit: kiesploegOu,
          },
          desired,
        );
      }
    } catch {
      // Het account bestaat; de staat probeert de reconcile straks opnieuw.
    }
  }

  // Wie geen @vtk.be-adres had, stond in geen enkele lijst van de ploeg (de
  // sync telt hem als "niet gekoppeld"). Nu wel: meteen erin, zonder op de
  // volgende ronde te wachten.
  const kiesploegId = plan.kiesploeg?.id;
  if (kiesploegId) after(() => pushMailGroupsForKiesploeg(kiesploegId));

  await logAudit({
    action: "create",
    entity: "user",
    target: "Google-accounts",
    summary: `${created.filter((c) => !c.error && c.password).length} accounts aangemaakt voor ${plan.label}`,
  });

  revalidatePath("/admin/groepsadressen/accounts");
  revalidatePath("/admin/kiesploeg");
  return { status: "done", created, nonce: Date.now() };
}
