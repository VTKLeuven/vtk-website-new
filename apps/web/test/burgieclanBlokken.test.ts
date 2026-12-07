import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  requireSession: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@vtk/db", () => ({
  prisma: { user: { findUnique: mocks.findUnique, findFirst: mocks.findFirst } },
}));
vi.mock("@/lib/session", () => ({ requireSession: mocks.requireSession }));

import { requireStudyMember } from "@/lib/burgieclan/member";
import { burgieclanAuthHeaders } from "@/lib/burgieclan/signature";

/**
 * Blokken op Burgieclan: de backend daar vraagt de routes van de app
 * (`/api/app/v1/studeren/*`) namens een lid, ondertekend met het pad en de query.
 */
describe("requireStudyMember", () => {
  const secret = "x".repeat(40);
  const identity = { sub: "u1", email: "r0@kuleuven.be", name: "Ada" };

  function signed(method: string, pathAndQuery: string, body = "", headerPath = pathAndQuery) {
    const headers = burgieclanAuthHeaders({ secret, method, path: headerPath, body, identity });
    return new Request(`https://vtk.be${pathAndQuery}`, {
      method,
      headers,
      ...(body ? { body } : {}),
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.BURGIECLAN_API_URL = "https://burgieclan.vtk.be";
    process.env.BURGIECLAN_SERVICE_SECRET = secret;
    mocks.findUnique.mockResolvedValue({ id: "u1", deletedAt: null });
    mocks.findFirst.mockResolvedValue(null);
    mocks.requireSession.mockRejectedValue(new Error("UNAUTHENTICATED"));
  });

  it("zonder handtekening is het de sessie van de app", async () => {
    mocks.requireSession.mockResolvedValue({ user: { id: "app-user" } });
    await expect(requireStudyMember(new Request("https://vtk.be/api/app/v1/studeren"))).resolves.toEqual({
      user: { id: "app-user" },
    });
  });

  it("aanvaardt wat Burgieclan tekende, en laat de body leesbaar", async () => {
    const body = '{"mode":"timer"}';
    const request = signed("POST", "/api/app/v1/studeren/sessie", body);
    await expect(requireStudyMember(request)).resolves.toEqual({ user: { id: "u1" } });
    expect(await request.text()).toBe(body);
    expect(mocks.requireSession).not.toHaveBeenCalled();
  });

  it("de query zit in de handtekening", async () => {
    const ok = signed("GET", "/api/app/v1/studeren/stad?periode=week&terug=0");
    await expect(requireStudyMember(ok)).resolves.toEqual({ user: { id: "u1" } });

    const other = signed("DELETE", "/api/app/v1/studeren/groepen/g1?lid=u2", "", "/api/app/v1/studeren/groepen/g1?lid=u3");
    await expect(requireStudyMember(other)).rejects.toThrow("UNAUTHENTICATED");
  });

  it("een foute handtekening valt niet terug op een cookie", async () => {
    mocks.requireSession.mockResolvedValue({ user: { id: "app-user" } });
    const request = signed("GET", "/api/app/v1/studeren", "", "/api/app/v1/studeren/winkel");
    await expect(requireStudyMember(request)).rejects.toThrow("UNAUTHENTICATED");
    expect(mocks.requireSession).not.toHaveBeenCalled();
  });

  it("een verwijderd of onbekend lid telt niet", async () => {
    mocks.findUnique.mockResolvedValue({ id: "u1", deletedAt: new Date() });
    await expect(requireStudyMember(signed("GET", "/api/app/v1/studeren"))).rejects.toThrow("UNAUTHENTICATED");

    mocks.findUnique.mockResolvedValue(null);
    await expect(requireStudyMember(signed("GET", "/api/app/v1/studeren"))).rejects.toThrow("UNAUTHENTICATED");
  });

  it("zonder geheim aanvaardt het niets", async () => {
    delete process.env.BURGIECLAN_SERVICE_SECRET;
    await expect(requireStudyMember(signed("GET", "/api/app/v1/studeren"))).rejects.toThrow("UNAUTHENTICATED");
  });
});
