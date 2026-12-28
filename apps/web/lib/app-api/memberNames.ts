/**
 * Een naam bij een bericht van een ander lid: de voornaam met de initialen van de achternaam,
 * "Noa Van Huele" wordt "Noa VH" (28 december 2026, intake #76). Met enkel de voornaam wist je
 * niet welke Stan of Emma het was. `fallback` is voor wie geen naam (meer) heeft.
 */
export function senderName(name: string | null | undefined, fallback: string): string {
  const [first, ...rest] = (name ?? "").trim().split(/\s+/);
  if (!first) return fallback;
  const initials = rest.map((word) => word.match(/\p{L}/u)?.[0]?.toUpperCase() ?? "").join("");
  return initials ? `${first} ${initials}` : first;
}
