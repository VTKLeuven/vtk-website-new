import { describe, expect, it } from "vitest";
import { ticketViewerContact } from "@/lib/ticketing/contactEmail";

const LOGIN = "driek.rediers@student.kuleuven.be";

describe("ticketViewerContact", () => {
  it("prefills the personal address when the member chose it", () => {
    expect(
      ticketViewerContact(LOGIN, {
        email: LOGIN,
        personalEmail: "driek@example.com",
        emailPreference: "PERSONAL",
      }).email,
    ).toBe("driek@example.com");
  });

  it("falls back to the login address without a personal one or a preference for it", () => {
    expect(
      ticketViewerContact(LOGIN, { email: LOGIN, personalEmail: null, emailPreference: "PERSONAL" })
        .email,
    ).toBe(LOGIN);
    expect(
      ticketViewerContact(LOGIN, {
        email: LOGIN,
        personalEmail: "driek@example.com",
        emailPreference: "UNIVERSITY",
      }).email,
    ).toBe(LOGIN);
  });

  it("falls back to the session address when the account cannot be read", () => {
    expect(ticketViewerContact(LOGIN, null)).toEqual({ email: LOGIN, ownEmails: [LOGIN] });
  });

  it("counts every address of the account as its own, in lower case", () => {
    expect(
      ticketViewerContact(LOGIN, {
        email: LOGIN,
        personalEmail: " Driek@Example.com ",
        emailPreference: "UNIVERSITY",
      }).ownEmails,
    ).toEqual([LOGIN, "driek@example.com"]);
  });
});
