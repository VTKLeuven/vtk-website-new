import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalWwwRedirectUrl } from "@/lib/canonicalHost";
import {
  browserCheckoutUrl,
  orderAccessCookieDomain,
  orderAccessCookieOptions,
} from "@/lib/ticketing/access";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("canonicalWwwRedirectUrl", () => {
  it("redirects GET and HEAD on www.<canonicalHost> to the canonical origin", () => {
    expect(
      canonicalWwwRedirectUrl({
        host: "www.vtk.be",
        method: "GET",
        pathname: "/tickets/archiecantus-2026",
        search: "?bron=mail",
        canonicalUrl: "https://vtk.be",
      })?.toString(),
    ).toBe("https://vtk.be/tickets/archiecantus-2026?bron=mail");

    expect(
      canonicalWwwRedirectUrl({
        host: "WWW.VTK.BE:443",
        method: "HEAD",
        pathname: "/",
        search: "",
        canonicalUrl: "https://vtk.be",
      })?.toString(),
    ).toBe("https://vtk.be/");
  });

  it("never redirects non-GET/HEAD requests", () => {
    expect(
      canonicalWwwRedirectUrl({
        host: "www.vtk.be",
        method: "POST",
        pathname: "/tickets/archiecantus-2026",
        search: "",
        canonicalUrl: "https://vtk.be",
      }),
    ).toBeNull();
  });

  it("ignores canonical, unrelated, or local hosts", () => {
    for (const host of ["vtk.be", "dev.vtk.be", "on.vtk.be", "localhost", "www.other.be"]) {
      expect(
        canonicalWwwRedirectUrl({
          host,
          method: "GET",
          pathname: "/tickets/archiecantus-2026",
          search: "",
          canonicalUrl: "https://vtk.be",
        }),
      ).toBeNull();
    }
  });

  it("does nothing when the canonical URL itself starts with www or is missing", () => {
    expect(
      canonicalWwwRedirectUrl({
        host: "www.vtk.be",
        method: "GET",
        pathname: "/",
        search: "",
        canonicalUrl: "https://www.vtk.be",
      }),
    ).toBeNull();

    expect(
      canonicalWwwRedirectUrl({
        host: "www.vtk.be",
        method: "GET",
        pathname: "/",
        search: "",
        canonicalUrl: "",
      }),
    ).toBeNull();
  });
});

describe("orderAccessCookieDomain and options", () => {
  it("uses BETTER_AUTH_COOKIE_DOMAIN when the request host matches it", () => {
    vi.stubEnv("BETTER_AUTH_COOKIE_DOMAIN", ".vtk.be");
    const expires = new Date("2026-12-31T00:00:00Z");

    expect(orderAccessCookieDomain("www.vtk.be")).toBe(".vtk.be");
    expect(orderAccessCookieDomain("vtk.be:443")).toBe(".vtk.be");
    expect(orderAccessCookieOptions(expires, "www.vtk.be")).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      domain: ".vtk.be",
      expires,
    });
  });

  it("keeps the cookie host-only on localhost or unrelated hosts", () => {
    vi.stubEnv("BETTER_AUTH_COOKIE_DOMAIN", ".vtk.be");
    const expires = new Date("2026-12-31T00:00:00Z");

    expect(orderAccessCookieDomain("localhost:3000")).toBeUndefined();
    expect(orderAccessCookieDomain("other.example")).toBeUndefined();
    expect(orderAccessCookieDomain(null)).toBeUndefined();
    expect("domain" in orderAccessCookieOptions(expires, "localhost:3000")).toBe(false);
  });

  it("keeps the cookie host-only when BETTER_AUTH_COOKIE_DOMAIN is unset", () => {
    vi.stubEnv("BETTER_AUTH_COOKIE_DOMAIN", "");
    const expires = new Date("2026-12-31T00:00:00Z");

    expect("domain" in orderAccessCookieOptions(expires, "www.vtk.be")).toBe(false);
  });
});

describe("browserCheckoutUrl", () => {
  it("relativizes same-origin hosted payment and order URLs", () => {
    expect(
      browserCheckoutUrl(
        "https://vtk.be/tickets/bestelling/ord-1/bancontact",
        "https://vtk.be",
      ),
    ).toBe("/tickets/bestelling/ord-1/bancontact");

    expect(
      browserCheckoutUrl(
        "https://vtk.be/en/tickets/bestelling/ord-1?from=checkout",
        "https://vtk.be",
      ),
    ).toBe("/en/tickets/bestelling/ord-1?from=checkout");
  });

  it("leaves external PSP checkout URLs untouched", () => {
    expect(
      browserCheckoutUrl(
        "https://www.mollie.com/checkout/select-method/tr_123",
        "https://vtk.be",
      ),
    ).toBe("https://www.mollie.com/checkout/select-method/tr_123");
  });

  it("leaves already-relative paths untouched", () => {
    expect(
      browserCheckoutUrl("/tickets/bestelling/ord-1/bancontact", "https://vtk.be"),
    ).toBe("/tickets/bestelling/ord-1/bancontact");
  });
});
