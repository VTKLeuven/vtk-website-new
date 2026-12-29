import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ superAdmin: true, upsert: vi.fn(), audit: vi.fn() }));
vi.mock("@vtk/db", () => ({ prisma: { setting: { upsert: mocks.upsert } } }));
vi.mock("@vtk/storage", () => ({ checkS3Connection: vi.fn(), resetS3Client: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), flush: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireSession: async () => ({ user: { id: "it", isSuperAdmin: mocks.superAdmin } }) }));
vi.mock("@/lib/audit", () => ({ logAudit: mocks.audit }));

const { saveExamRecallAction } = await import("@/app/actions/it");

const form = (on?: string) => {
  const data = new FormData();
  if (on !== undefined) data.set("on", on);
  return data;
};
const saved = () => mocks.upsert.mock.calls.map(([call]) => call.update.value);

describe('de schakelaar van "Wat vroegen ze?"', () => {
  beforeEach(() => {
    mocks.superAdmin = true;
    mocks.upsert.mockReset();
    mocks.audit.mockReset();
  });

  it("zet aan en uit, en houdt bij wie dat deed", async () => {
    await saveExamRecallAction({ status: "idle" } as never, form("true"));
    await saveExamRecallAction({ status: "idle" } as never, form("false"));
    expect(saved()).toEqual([{ on: true }, { on: false }]);
    expect(mocks.audit.mock.calls.map(([entry]) => entry.summary)).toEqual(["aangezet", "uitgezet"]);
  });

  it("zet nooit per ongeluk aan", async () => {
    await saveExamRecallAction({ status: "idle" } as never, form());
    await saveExamRecallAction({ status: "idle" } as never, form("ja"));
    expect(saved()).toEqual([{ on: false }, { on: false }]);
  });

  it("is enkel voor superadmins", async () => {
    mocks.superAdmin = false;
    await expect(saveExamRecallAction({ status: "idle" } as never, form("true"))).rejects.toThrow("FORBIDDEN");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
