import { describe, expect, it } from "vitest";
import { authCookieMode } from "@vtk/auth";

describe("authCookieMode", () => {
  it("houdt de cookie veilig op een server achter HTTPS", () => {
    expect(authCookieMode({ NODE_ENV: "production", BETTER_AUTH_URL: "https://vtk.be" })).toEqual({
      secure: true,
      trustedOrigins: ["https://*.vtk.be", "https://vtk.be"],
    });
    expect(authCookieMode({ NODE_ENV: "production" }).secure).toBe(true);
  });

  it("geeft een productiebuild over http de cookie van next dev", () => {
    const mode = authCookieMode({ NODE_ENV: "production", BETTER_AUTH_URL: '"http://apollo:3000"' });
    expect(mode.secure).toBe(false);
    expect(mode.trustedOrigins).toEqual(["http://apollo:3000", "http://localhost:3000", "http://localhost:3001"]);
  });

  it("verandert niets aan next dev", () => {
    expect(authCookieMode({ NODE_ENV: "development", BETTER_AUTH_URL: "https://vtk.be" }).secure).toBe(false);
  });
});
