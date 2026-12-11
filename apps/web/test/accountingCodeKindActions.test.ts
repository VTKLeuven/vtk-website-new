import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Wat de server weigert, los van wat de keuzelijst toont (review van Dopl
 * WEBSITE-106): een opbrengst wordt nooit een kost of omgekeerd, ook niet door
 * een code te hernummeren of een subcode te verhuizen, en een formulier dat
 * een opbrengst vraagt, bewaart geen kostencode. Anders toonde de keuzelijst in
 * het rood "is een kostencode" en meldde opslaan in het groen dat het gelukt was.
 */

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
  deleteCode: vi.fn(),
  transaction: vi.fn(),
  revalidatePath: vi.fn(),
  saveMembershipConfig: vi.fn(),
  approveTicketCodes: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@vtk/db", () => ({
  prisma: {
    accountingCode: {
      findUnique: mocks.findUnique,
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      count: mocks.count,
      delete: mocks.deleteCode,
    },
    $transaction: mocks.transaction,
  },
}));
vi.mock("@/lib/session", () => ({
  requirePermission: vi.fn(async () => ({ user: { id: "user-1" } })),
  requireSession: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("@/lib/inkomsten/server", () => ({ rematchOpenTransactions: vi.fn() }));
vi.mock("@/lib/inkomsten/ticketCodesServer", () => ({
  approveTicketCode: vi.fn(),
  approveTicketCodes: mocks.approveTicketCodes,
  withdrawTicketCodeApproval: vi.fn(),
}));
vi.mock("@/lib/membership", () => ({
  getMembershipConfig: vi.fn(async () => ({ externalPriceCents: 2000, honoraryPriceCents: 2000 })),
  membershipOffer: vi.fn(),
  recordMembershipChoice: vi.fn(),
  saveMembershipConfig: mocks.saveMembershipConfig,
}));
vi.mock("@/lib/membership/payments", () => ({ closeOpenMembershipCheckouts: vi.fn() }));

import {
  deleteAccountingCodeAction,
  reorderAccountingCodesAction,
  updateAccountingCodeAction,
} from "@/app/actions/accountingCodes";
import { saveMembershipConfigAction } from "@/app/actions/membership";
import { approveTicketCodesAction } from "@/app/actions/ticketCodes";
import { accountingCodesFit } from "@/lib/accounting/server";
import { SAVE_IDLE } from "@/lib/saveState";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.transaction.mockImplementation(async (run: (tx: unknown) => unknown) =>
    run({ accountingCode: { update: vi.fn(), findMany: vi.fn(async () => []) } }),
  );
});

describe("een code bewerken", () => {
  it("maakt van een opbrengst geen kostencode door het nummer te veranderen", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "rev",
      code: "700100",
      name: "Activiteiten",
      parentId: null,
      parent: null,
      children: [{ id: "sub", code: "700100 10001" }],
    });
    const result = await updateAccountingCodeAction(SAVE_IDLE, form({ id: "rev", code: "600100", name: "Activiteiten" }));
    expect(result).toMatchObject({ status: "error", code: "KIND_CHANGE" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("hernummert wel binnen de eigen soort", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "rev",
      code: "700100",
      name: "Activiteiten",
      parentId: null,
      parent: null,
      children: [],
    });
    const result = await updateAccountingCodeAction(SAVE_IDLE, form({ id: "rev", code: "700200", name: "Activiteiten" }));
    expect(result.status).toBe("success");
    expect(mocks.transaction).toHaveBeenCalledOnce();
  });

  it("zet een subcode niet onder een hoofdrekening van de andere soort", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "sub",
      code: "700100 10001",
      name: "Cantussen",
      parentId: "rev",
      parent: { code: "700100" },
      children: [],
    });
    mocks.findFirst.mockResolvedValue({ code: "600100" });
    const result = await updateAccountingCodeAction(
      SAVE_IDLE,
      form({ id: "sub", code: "10001", name: "Cantussen", parentId: "cost" }),
    );
    expect(result).toMatchObject({ status: "error", code: "KIND_CHANGE" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});

describe("slepen", () => {
  it("verhuist een subcode niet naar een hoofdrekening van de andere soort", async () => {
    mocks.findFirst.mockResolvedValue({ id: "cost", code: "600100" });
    mocks.findMany.mockResolvedValue([
      { id: "own", code: "600100 10001", name: "Cantussen", parentId: "cost" },
      { id: "sub", code: "700100 10002", name: "TD's", parentId: "rev" },
    ]);
    mocks.count.mockResolvedValue(1);
    const result = await reorderAccountingCodesAction({ parentId: "cost", ids: ["own", "sub"] });
    expect(result).toMatchObject({ status: "error", code: "KIND_CHANGE" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});

describe("een formulier dat een opbrengst vraagt", () => {
  it("weigert een kostencode als code van het lidgeld", async () => {
    mocks.findUnique.mockResolvedValue({ code: "600100" });
    const result = await saveMembershipConfigAction(
      SAVE_IDLE,
      form({ externalPrice: "20", honoraryPrice: "20", accountingCodeId: "cost" }),
    );
    expect(result).toMatchObject({ status: "error", code: "REVENUE_CODE_REQUIRED" });
    expect(mocks.saveMembershipConfig).not.toHaveBeenCalled();
  });

  it("kijkt elke gekozen code na, en laat een lege keuze of een onbekende id aan de aanroeper", async () => {
    mocks.findMany.mockResolvedValue([{ code: "700100" }, { code: "600100 10001" }]);
    expect(await accountingCodesFit(["rev", "cost"], "revenue")).toBe(false);
    mocks.findMany.mockResolvedValue([{ code: "700100" }, { code: "488000" }]);
    expect(await accountingCodesFit(["rev", "deposit"], "revenue")).toBe(true);
    // Geen keuze: niets op te zoeken.
    mocks.findMany.mockClear();
    expect(await accountingCodesFit([null, ""], "cost")).toBe(true);
    expect(await accountingCodesFit(["any"], "both")).toBe(true);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it("weigert bij bulk goedkeuren van ticketverkopen een selectie met een kostencode", async () => {
    mocks.findMany.mockResolvedValue([{ code: "700100" }, { code: "600100" }]);
    const data = new FormData();
    data.append("item", "ev1:rev");
    data.append("item", "ev2:cost");
    const result = await approveTicketCodesAction(SAVE_IDLE, data);
    expect(result).toMatchObject({ status: "error", code: "REVENUE_CODE_REQUIRED" });
    expect(mocks.approveTicketCodes).not.toHaveBeenCalled();
  });

  it("keurt bij bulk goedkeuren van ticketverkopen opbrengstcodes wel goed", async () => {
    mocks.findMany.mockResolvedValue([{ code: "700100" }, { code: "488000" }]);
    mocks.approveTicketCodes.mockResolvedValue({
      approved: [{ id: "ev1", title: "TD", code: "700100" }],
      already: 0,
      changed: 0,
    });
    const data = new FormData();
    data.append("item", "ev1:rev");
    data.append("item", "ev2:deposit");
    const result = await approveTicketCodesAction(SAVE_IDLE, data);
    expect(result.status).toBe("success");
    expect(mocks.approveTicketCodes).toHaveBeenCalledWith(
      [
        { eventId: "ev1", codeId: "rev" },
        { eventId: "ev2", codeId: "deposit" },
      ],
      "user-1",
    );
  });
});

describe("een code verwijderen", () => {
  it("ververst ook de inkomstenpagina's in beide talen", async () => {
    mocks.findUnique.mockResolvedValue({
      code: "600100",
      name: "Drank",
      _count: { children: 0 },
    });
    const result = await deleteAccountingCodeAction(form({ id: "cost" }));
    expect(result.status).toBe("success");
    expect(mocks.deleteCode).toHaveBeenCalledWith({ where: { id: "cost" } });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/inkomsten", "layout");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/en/admin/inkomsten", "layout");
  });
});
