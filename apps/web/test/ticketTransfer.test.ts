import { describe, expect, it } from "vitest";
import {
  currentHolderId,
  nextHolderId,
  recipientRefusal,
  ticketVisibleTo,
  transferRefusal,
} from "@/lib/ticketing/transferRules";
import { ticketTransferredMail } from "@/lib/ticketing/mail";

const now = new Date("2026-12-02T12:00:00Z");
const base = {
  actorUserId: "koper",
  holderUserId: null,
  buyerUserId: "koper",
  ticketStatus: "VALID",
  checkedInAt: null,
  orderStatus: "PAID",
  eventStatus: "PUBLISHED",
  eventEndsAt: new Date("2026-12-10T23:00:00Z"),
  honoraryPrice: false,
  refundPending: false,
  now,
};

describe("transferRefusal", () => {
  it("laat de koper een geldig ticket overdragen", () => {
    expect(transferRefusal(base)).toBeNull();
  });

  it("laat na een overdracht enkel de houder verder, niet meer de koper", () => {
    expect(transferRefusal({ ...base, holderUserId: "vriend" })).toBe("NOT_YOURS");
    expect(transferRefusal({ ...base, holderUserId: "vriend", actorUserId: "vriend" })).toBeNull();
  });

  it("weigert wie het ticket niet heeft, ook een bestelling zonder account", () => {
    expect(transferRefusal({ ...base, actorUserId: "iemand" })).toBe("NOT_YOURS");
    expect(transferRefusal({ ...base, buyerUserId: null, actorUserId: "iemand" })).toBe("NOT_YOURS");
  });

  it("weigert een gescand, ongeldig, terugbetaald of voorbij ticket", () => {
    expect(transferRefusal({ ...base, checkedInAt: now })).toBe("CHECKED_IN");
    expect(transferRefusal({ ...base, ticketStatus: "REFUNDED" })).toBe("NOT_VALID");
    expect(transferRefusal({ ...base, orderStatus: "REFUNDED" })).toBe("NOT_VALID");
    expect(transferRefusal({ ...base, eventStatus: "CANCELLED" })).toBe("NOT_VALID");
    expect(transferRefusal({ ...base, eventEndsAt: now })).toBe("EVENT_OVER");
    expect(transferRefusal({ ...base, honoraryPrice: true })).toBe("HONORARY");
    expect(transferRefusal({ ...base, refundPending: true })).toBe("REFUND_PENDING");
  });

  it("laat een deels terugbetaalde bestelling haar overige tickets overdragen", () => {
    expect(transferRefusal({ ...base, orderStatus: "PARTIALLY_REFUNDED" })).toBeNull();
  });
});

describe("ontvanger en houder", () => {
  it("noemt geen naam, enkel of het account bestaat en of het een ander is", () => {
    expect(recipientRefusal("koper", null)).toBe("RECIPIENT_NOT_FOUND");
    expect(recipientRefusal("koper", "koper")).toBe("SELF");
    expect(recipientRefusal("koper", "vriend")).toBeNull();
  });

  it("zet de kolom terug op leeg wanneer het ticket terug naar de koper gaat", () => {
    expect(nextHolderId("vriend", "koper")).toBe("vriend");
    expect(nextHolderId("koper", "koper")).toBeNull();
    expect(currentHolderId({ holderUserId: null }, { buyerUserId: "koper" })).toBe("koper");
    expect(currentHolderId({ holderUserId: "vriend" }, { buyerUserId: "koper" })).toBe("vriend");
  });
});

describe("ticketVisibleTo", () => {
  const own = { holderUserId: null };
  const given = { holderUserId: "vriend" };

  it("toont de koper wat er nog over is, ook regels zonder ticket", () => {
    expect(ticketVisibleTo(own, { kind: "buyer" })).toBe(true);
    expect(ticketVisibleTo(null, { kind: "buyer" })).toBe(true);
    expect(ticketVisibleTo(given, { kind: "buyer" })).toBe(false);
  });

  it("toont de houder enkel de eigen tickets", () => {
    expect(ticketVisibleTo(given, { kind: "holder", userId: "vriend" })).toBe(true);
    expect(ticketVisibleTo(own, { kind: "holder", userId: "vriend" })).toBe(false);
    expect(ticketVisibleTo(null, { kind: "holder", userId: "vriend" })).toBe(false);
    expect(ticketVisibleTo({ holderUserId: "ander" }, { kind: "holder", userId: "vriend" })).toBe(false);
  });

  it("toont een superadmin alles", () => {
    expect(ticketVisibleTo(given, { kind: "all" })).toBe(true);
  });
});

describe("ticketTransferredMail", () => {
  it("gaat naar de nieuwe houder en zegt dat de oude QR vervalt", () => {
    const mail = ticketTransferredMail({
      locale: "nl",
      recipientName: "Fien",
      recipientEmail: "fien@voorbeeld.test",
      fromName: "Wannes",
      ticketTypeName: "Inkom",
      eventName: "Cantus",
      orderNumber: "VTK-1",
      ticketUrl: "https://vtk.be/tickets/bestelling/x",
    });
    expect(mail.to).toBe("fien@voorbeeld.test");
    expect(mail.subject).toBe("Wannes droeg je een ticket voor Cantus over");
    expect(mail.text).toContain("nieuwe QR-code");
    expect(mail.text).not.toContain("#access=");
  });
});
