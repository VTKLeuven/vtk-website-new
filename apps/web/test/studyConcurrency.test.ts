import { describe, expect, it } from "vitest";

import {
  chainSessions,
  concurrencyPerDay,
  mergeIntervals,
  quarterLabel,
  subtractPauses,
  weekdayHourGrid,
  type Interval,
} from "@/lib/study-concurrency";

/** Een moment op de Brusselse klok in december (UTC+1). */
const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+01:00`);

describe("subtractPauses", () => {
  it("haalt een pauze uit het midden", () => {
    expect(subtractPauses(0, 100, [[40, 60]])).toEqual([
      [0, 40],
      [60, 100],
    ]);
  });

  it("negeert pauzes buiten het stuk en voegt overlappende samen", () => {
    expect(
      subtractPauses(10, 100, [
        [0, 5],
        [30, 50],
        [40, 70],
        [120, 130],
      ]),
    ).toEqual([
      [10, 30],
      [70, 100],
    ]);
  });

  it("telt een rij zonder gekende pauzes van begin tot einde", () => {
    expect(subtractPauses(0, 100, null)).toEqual([[0, 100]]);
  });
});

describe("mergeIntervals", () => {
  it("voegt een geknipte sessie van hetzelfde lid samen", () => {
    expect(
      mergeIntervals([
        [50, 100],
        [0, 50],
        [200, 300],
      ]),
    ).toEqual([
      [0, 100],
      [200, 300],
    ]);
  });
});

describe("concurrencyPerDay", () => {
  const day = "2026-12-10";
  const anna: Interval[] = [[at(day, "14:00"), at(day, "16:00")]];
  const bert: Interval[] = [[at(day, "15:00"), at(day, "15:20")]];
  const cas: Interval[] = [[at(day, "15:20"), at(day, "17:00")]];

  it("vindt de piek en wanneer ze viel", () => {
    const [result] = concurrencyPerDay([anna, bert, cas], day, day);
    expect(result!.peak).toBe(2);
    expect(result!.peakAt).toBe(at(day, "15:00"));
    expect(result!.members).toBe(3);
    expect(result!.seconds).toBe((120 + 20 + 100) * 60);
  });

  it("telt een einde en een begin op hetzelfde moment niet als drie", () => {
    const [result] = concurrencyPerDay([anna, bert, cas], day, day);
    // Om 15:20 stopt Bert en begint Cas: het blijven er twee.
    expect(result!.quarters[61]).toBe(2);
    expect(Math.max(...result!.quarters)).toBe(2);
  });

  it("geeft per kwartier het hoogste aantal", () => {
    const [result] = concurrencyPerDay([anna, bert, cas], day, day);
    expect(result!.quarters).toHaveLength(96);
    expect(result!.quarters[55]).toBe(0); // 13:45
    expect(result!.quarters[56]).toBe(1); // 14:00
    expect(result!.quarters[60]).toBe(2); // 15:00
    expect(result!.quarters[67]).toBe(1); // 16:45, enkel Cas
    expect(result!.quarters[68]).toBe(0); // 17:00
  });

  it("legt een nachtsessie op de dagen waarop ze viel", () => {
    const night: Interval[] = [[at(day, "23:00"), at("2026-12-11", "02:00")]];
    const [first, second] = concurrencyPerDay([night], day, "2026-12-11");
    expect(first!.seconds).toBe(3600);
    expect(second!.seconds).toBe(2 * 3600);
    expect(second!.quarters[0]).toBe(1);
    expect(second!.peakAt).toBe(at("2026-12-11", "00:00"));
  });

  it("begint met wie al bezig was voor de eerste dag", () => {
    const early: Interval[] = [[at("2026-12-09", "22:00"), at(day, "01:00")]];
    const [result] = concurrencyPerDay([early], day, day);
    expect(result!.quarters[0]).toBe(1);
    expect(result!.quarters[4]).toBe(0);
  });

  it("geeft een lege dag zonder piek", () => {
    const [result] = concurrencyPerDay([], day, day);
    expect(result!.peak).toBe(0);
    expect(result!.peakAt).toBeNull();
  });

  it("heeft ook op de dag van de zomeruurwissel 96 kwartieren", () => {
    const [result] = concurrencyPerDay([], "2027-03-28", "2027-03-28");
    expect(result!.quarters).toHaveLength(96);
  });
});

describe("weekdayHourGrid", () => {
  it("middelt het hoogste aantal per uur over de dagen met die weekdag", () => {
    const quarters = (hour: number, value: number) => Array.from({ length: 96 }, (_, q) => (Math.floor(q / 4) === hour ? value : 0));
    const grid = weekdayHourGrid([
      // 7 en 14 december 2026 zijn maandagen.
      { day: "2026-12-07", quarters: quarters(14, 4), peak: 4, peakAt: 0, seconds: 0, members: 4 },
      { day: "2026-12-14", quarters: quarters(14, 2), peak: 2, peakAt: 0, seconds: 0, members: 2 },
    ]);
    expect(grid[0]![14]).toBe(3);
    expect(grid[0]![15]).toBe(0);
    expect(grid[1]![14]).toBeNull();
  });
});

describe("quarterLabel", () => {
  it("schrijft het kwartier als uur", () => {
    expect(quarterLabel(0)).toBe("00:00");
    expect(quarterLabel(57)).toBe("14:15");
  });
});

describe("chainSessions", () => {
  const row = (userId: string, hhmm: string, endedReason: string | null, buildId: string | null) => ({
    userId,
    startedAt: new Date(at("2026-12-10", hhmm)),
    endedReason,
    buildId,
  });

  it("voegt een sessie die aan het slot geknipt werd samen", () => {
    const chains = chainSessions([
      row("a", "14:00", "lock", "b1"),
      row("a", "14:30", "user", "b1"),
      row("a", "16:00", "user", "b2"),
      row("b", "14:30", "user", "b3"),
    ]);
    expect(chains.map((chain) => chain.length)).toEqual([2, 1, 1]);
  });

  it("voegt een sessie die bij een vakwissel geknipt werd samen", () => {
    expect(chainSessions([row("a", "14:00", "subject", "b1"), row("a", "14:40", "user", "b1")])).toHaveLength(1);
  });

  it("voegt een pomodoro waarvan je een pauze oversloeg samen", () => {
    expect(chainSessions([row("a", "14:00", "skip", "b1"), row("a", "14:27", "user", "b1")])).toHaveLength(1);
  });

  it("knoopt geen sessie aan die van een ander gebouw is", () => {
    expect(chainSessions([row("a", "14:00", "lock", "b1"), row("a", "14:30", "user", "b2")])).toHaveLength(2);
  });
});
