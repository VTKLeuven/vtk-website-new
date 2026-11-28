import { describe, expect, it } from "vitest";
import { canAddToAppleWallet } from "@/lib/ticketing/walletDevice";

describe("canAddToAppleWallet", () => {
  it("toont het badge op een iPhone, iPad en Mac", () => {
    expect(
      canAddToAppleWallet(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
      )
    ).toBe(true);
    expect(
      canAddToAppleWallet(
        "Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1"
      )
    ).toBe(true);
    // Een Mac, en ook een iPad die de desktopsite vraagt.
    expect(
      canAddToAppleWallet(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"
      )
    ).toBe(true);
  });

  it("laat het badge weg op Android, Windows en zonder user-agent", () => {
    expect(
      canAddToAppleWallet(
        "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"
      )
    ).toBe(false);
    expect(
      canAddToAppleWallet(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
      )
    ).toBe(false);
    expect(canAddToAppleWallet(null)).toBe(false);
    expect(canAddToAppleWallet("")).toBe(false);
  });
});
