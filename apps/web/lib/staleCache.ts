import "server-only";

/**
 * Een cache in het geheugen van het proces, voor zwaar rekenwerk in de admin
 * dat voor iedereen hetzelfde antwoord geeft (de statistieken van de app en van
 * Blokken, wie de app heeft).
 *
 * Waarom niet `unstable_cache`: die serialiseert naar JSON, en deze antwoorden
 * zitten vol `Date`s (zie de kop van lib/cachedContent.ts). Hier blijft het
 * object zelf bewaard, dus een datum blijft een datum.
 *
 * - Jonger dan `freshMs`: meteen het bewaarde antwoord.
 * - Jonger dan `staleMs`: meteen het bewaarde antwoord, en op de achtergrond een
 *   nieuw. Wie een tabblad opent, wacht dus nooit op het rekenwerk zolang er
 *   iemand in de laatste minuten keek.
 * - Ouder, of nog niets: wachten op een nieuw antwoord. Ouder dan `staleMs` toont
 *   het nooit, zodat "studeert nu" niet een uur oud kan zijn.
 *
 * Twee gelijktijdige aanvragen voor dezelfde sleutel delen één berekening.
 * `computedAt` zegt de pagina hoe oud wat ze toont is.
 */
export type Cached<T> = { value: T; computedAt: Date };

type Entry<T> = { value?: T; at: number; pending?: Promise<T> };

export function staleCache<A extends unknown[], T>(
  keyOf: (...args: A) => string,
  load: (...args: A) => Promise<T>,
  { freshMs, staleMs, maxEntries = 50 }: { freshMs: number; staleMs: number; maxEntries?: number },
) {
  const entries = new Map<string, Entry<T>>();

  function refresh(key: string, args: A): Promise<T> {
    const entry = entries.get(key) ?? { at: 0 };
    if (entry.pending) return entry.pending;
    const pending = load(...args).then(
      (value) => {
        entries.set(key, { value, at: Date.now() });
        if (entries.size > maxEntries) {
          // De oudste sleutel eruit; een Map houdt de volgorde van toevoegen.
          const oldest = entries.keys().next().value;
          if (oldest !== undefined && oldest !== key) entries.delete(oldest);
        }
        return value;
      },
      (error: unknown) => {
        const current = entries.get(key);
        if (current) delete current.pending;
        throw error;
      },
    );
    entries.set(key, { ...entry, pending });
    return pending;
  }

  return {
    async get(...args: A): Promise<Cached<T>> {
      const key = keyOf(...args);
      const entry = entries.get(key);
      const age = entry ? Date.now() - entry.at : Infinity;
      if (entry?.value !== undefined && age < staleMs) {
        if (age >= freshMs) {
          refresh(key, args).catch((error: unknown) => console.error("[staleCache] refresh failed", key, error));
        }
        return { value: entry.value, computedAt: new Date(entry.at) };
      }
      const value = await refresh(key, args);
      return { value, computedAt: new Date(entries.get(key)?.at ?? Date.now()) };
    },

    /** Rekent op de achtergrond uit wat nog niet vers is; voor een tabblad dat je straks opent. */
    warm(...args: A): void {
      const key = keyOf(...args);
      const entry = entries.get(key);
      if (entry?.value !== undefined && Date.now() - entry.at < freshMs) return;
      refresh(key, args).catch((error: unknown) => console.error("[staleCache] warm failed", key, error));
    },
  };
}
