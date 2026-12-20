/** Voorspelbaar toeval: hetzelfde zaadje geeft altijd hetzelfde. Geen databank, geen server-only. */

/** Een klein, voorspelbaar toevalsgetal (mulberry32), tussen 0 en 1. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Een getal uit een tekst, om te zaaien. */
export function hashString(text: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

/** 0 tot n − 1 door elkaar, altijd dezelfde volgorde voor hetzelfde zaadje. */
export function shuffled(n: number, seed: number): number[] {
  const random = seededRandom(seed);
  const order = Array.from({ length: n }, (_, index) => index);
  for (let index = n - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [order[index], order[other]] = [order[other], order[index]];
  }
  return order;
}

/**
 * Het zaadje van de n-de poging (vanaf 1) in een spel en een periode van de
 * ranglijst (`from`, haar eerste dag): voor iedereen hetzelfde, zodat de ranglijst
 * dezelfde puzzels vergelijkt. Tussen 0 en 2^31, zoals een uitdaging het aanvaardt.
 */
export function attemptSeed(game: string, from: string, attempt: number): number {
  return hashString(`spel:${game}:${from}:${attempt}`) % 2_147_483_647;
}
