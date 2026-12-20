/**
 * Een rem op de live vragen aan de provincie ("Beschikbaar van ... tot ...?").
 *
 * Elk lid kan die vraag stellen, en elke vraag die niet in het korte geheugen
 * zit, wordt een aanvraag bij RentMagic. Zonder rem kan één script de API van
 * de provincie in een lus aanspreken, en dan blokkeren zij ons adres, ook voor
 * de nachtelijke ronde (D8 zegt: rustig). Daarom twee plafonds over een
 * glijdend venster: per lid en voor de hele server. Puur, zonder klok of
 * database, zodat het te testen is.
 */
export type LiveLimitConfig = {
  windowMs: number;
  perUser: number;
  total: number;
};

export const LIVE_LIMIT: LiveLimitConfig = {
  windowMs: 10 * 60 * 1000,
  perUser: 10,
  total: 60,
};

export class LiveLimiter {
  private readonly all: number[] = [];
  private readonly byUser = new Map<string, number[]>();

  constructor(private readonly config: LiveLimitConfig = LIVE_LIMIT) {}

  /** Mag dit lid nu een live vraag stellen? Zo ja, dan telt ze meteen mee. */
  take(userId: string, now: number): boolean {
    const since = now - this.config.windowMs;
    prune(this.all, since);
    const mine = this.byUser.get(userId) ?? [];
    prune(mine, since);
    if (mine.length >= this.config.perUser || this.all.length >= this.config.total) {
      if (mine.length === 0) this.byUser.delete(userId);
      return false;
    }
    mine.push(now);
    this.all.push(now);
    this.byUser.set(userId, mine);
    // Wie lang niets vroeg, hoeft niet in het geheugen te blijven.
    for (const [key, stamps] of this.byUser) {
      prune(stamps, since);
      if (stamps.length === 0) this.byUser.delete(key);
    }
    return true;
  }
}

function prune(stamps: number[], since: number) {
  while (stamps.length > 0 && stamps[0] <= since) stamps.shift();
}

/**
 * Eén live vraag tegelijk, met een pauze ertussen, zoals de nachtelijke ronde:
 * tien leden die tegelijk klikken, worden tien vragen na elkaar.
 */
export function serialized(gapMs: number, sleep: (ms: number) => Promise<void>) {
  let chain: Promise<unknown> = Promise.resolve();
  let last = 0;
  return function run<T>(task: () => Promise<T>): Promise<T> {
    const next = chain.then(async () => {
      const wait = last + gapMs - Date.now();
      if (wait > 0) await sleep(wait);
      try {
        return await task();
      } finally {
        last = Date.now();
      }
    });
    chain = next.catch(() => undefined);
    return next;
  };
}
