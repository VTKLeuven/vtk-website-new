import { describe, expect, it } from "vitest";
import { contrastRatio, walletColours } from "@/lib/ticketing/wallet/colours";

describe("walletColours", () => {
  it("geeft een event zonder eigen kleuren een navy pas met gele labels", () => {
    const colours = walletColours({ backgroundColor: "#EFF2F8", textColor: "#0A0F1F", accentColor: "#FFD23F" });
    expect(colours).toEqual({ background: "#0E1A36", foreground: "#FFFFFF", label: "#FFD23F", dark: true });
  });

  it("doet hetzelfde voor de oude standaardgrond van voor november 2026", () => {
    expect(walletColours({ backgroundColor: "#f8f8f5", textColor: "#0A0F1F", accentColor: "#F2B632" }).background).toBe(
      "#0E1A36"
    );
  });

  it("houdt een eigen accentkleur op navy wanneer die leesbaar is, anders geel", () => {
    expect(walletColours({ backgroundColor: "#EFF2F8", textColor: "#0A0F1F", accentColor: "#7FE0C2" }).label).toBe("#7FE0C2");
    expect(walletColours({ backgroundColor: "#EFF2F8", textColor: "#0A0F1F", accentColor: "#283583" }).label).toBe("#FFD23F");
  });

  it("houdt eigen kleuren, maar een te zwak accent wijkt voor de tekstkleur", () => {
    // De Mechanix Lasworkshop van november 2026: petrol op zand haalt 3,45:1.
    const colours = walletColours({ backgroundColor: "#ebe0cf", textColor: "#283583", accentColor: "#0c8486" });
    expect(colours).toEqual({ background: "#EBE0CF", foreground: "#283583", label: "#283583", dark: false });
  });

  it("vervangt een onleesbare tekstkleur door wit of inkt", () => {
    const colours = walletColours({ backgroundColor: "#1B1B1B", textColor: "#222222", accentColor: "#333333" });
    expect(colours.foreground).toBe("#FFFFFF");
    expect(colours.label).toBe("#FFFFFF");
    expect(colours.dark).toBe(true);
  });

  it("haalt altijd 4,5:1 voor tekst en labels", () => {
    for (const design of [
      { backgroundColor: "#EFF2F8", textColor: "#0A0F1F", accentColor: "#FFD23F" },
      { backgroundColor: "#ebe0cf", textColor: "#283583", accentColor: "#0c8486" },
      { backgroundColor: "#FFD23F", textColor: "#FFFFFF", accentColor: "#FFFFFF" },
      { backgroundColor: "#777777", textColor: "#888888", accentColor: "#999999" },
    ]) {
      const colours = walletColours(design);
      expect(contrastRatio(colours.foreground, colours.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colours.label, colours.background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
