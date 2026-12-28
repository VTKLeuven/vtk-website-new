import { describe, expect, it } from "vitest";

import { brusselsMinutesOfDay, brusselsYMD, ymdKey } from "@/lib/brussels";

/** `lib/brussels` onthoudt de offset per uur; het moet precies blijven wat `Intl` zegt. */
describe("brusselse klok tegenover Intl", () => {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels", year: "numeric", month: "2-digit", day: "2-digit" });
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Brussels", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const check = (time: number) => {
    const at = new Date(time);
    const minutes = brusselsMinutesOfDay(at);
    const hhmm = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    expect(`${ymdKey(brusselsYMD(at))} ${hhmm}`, at.toISOString()).toBe(`${day.format(at)} ${clock.format(at)}`);
  };

  it("klopt rond elke klokwissel", () => {
    for (const change of ["1977-04-03T01:00:00Z", "1995-09-24T01:00:00Z", "2026-03-29T01:00:00Z", "2026-10-25T01:00:00Z", "2027-03-28T01:00:00Z"]) {
      for (let minutes = -180; minutes <= 180; minutes += 7) check(Date.parse(change) + minutes * 60_000);
    }
  });

  it("klopt verspreid over zestig jaar, ook voor 1970", () => {
    for (let time = Date.parse("1965-01-01T00:00:00Z"); time < Date.parse("2030-01-01T00:00:00Z"); time += 5.37 * 86_400_000) check(time);
  });
});
