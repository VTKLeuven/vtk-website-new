import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { staleCache } from "@/lib/staleCache";

describe("staleCache", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function counter() {
    let calls = 0;
    const load = vi.fn(async (key: string) => {
      calls += 1;
      return { key, calls, at: new Date() };
    });
    return { load, cache: staleCache((key: string) => key, load, { freshMs: 60_000, staleMs: 600_000 }) };
  }

  it("rekent een vers antwoord niet opnieuw uit, en een datum blijft een datum", async () => {
    const { load, cache } = counter();
    const first = await cache.get("a");
    vi.advanceTimersByTime(30_000);
    const second = await cache.get("a");
    expect(load).toHaveBeenCalledTimes(1);
    expect(second.value).toBe(first.value);
    expect(second.value.at).toBeInstanceOf(Date);
  });

  it("toont een oud antwoord meteen en rekent op de achtergrond een nieuw", async () => {
    const { load, cache } = counter();
    await cache.get("a");
    vi.advanceTimersByTime(120_000);
    const stale = await cache.get("a");
    expect(stale.value.calls).toBe(1);
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    const fresh = await cache.get("a");
    expect(fresh.value.calls).toBe(2);
  });

  it("wacht op een nieuw antwoord wanneer het bewaarde te oud is", async () => {
    const { cache } = counter();
    await cache.get("a");
    vi.advanceTimersByTime(700_000);
    const result = await cache.get("a");
    expect(result.value.calls).toBe(2);
    expect(result.computedAt.getTime()).toBe(Date.now());
  });

  it("deelt één berekening tussen gelijktijdige aanvragen", async () => {
    const { load, cache } = counter();
    const [a, b] = await Promise.all([cache.get("a"), cache.get("a")]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(a.value).toBe(b.value);
  });

  it("onthoudt een fout niet", async () => {
    let fail = true;
    const cache = staleCache(
      () => "k",
      async () => {
        if (fail) throw new Error("boem");
        return 1;
      },
      { freshMs: 60_000, staleMs: 600_000 },
    );
    await expect(cache.get()).rejects.toThrow("boem");
    fail = false;
    await expect(cache.get()).resolves.toMatchObject({ value: 1 });
  });

  it("warm rekent voor zodat de volgende get niet wacht", async () => {
    const { load, cache } = counter();
    cache.warm("b");
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    await cache.get("b");
    expect(load).toHaveBeenCalledTimes(1);
  });
});
