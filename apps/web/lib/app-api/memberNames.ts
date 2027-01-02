/**
 * Hoe een groepsgenoot in Samen blokken heet: op een briefje, een succeswens, een por, een
 * vraag om pauze en op zijn eiland.
 *
 * Gewoon de voornaam. Enkel als er voor wie het leest meer dan één persoon met die voornaam
 * op bezoek kan komen (een groepsgenoot of een vriend, `visitorNames` in `studyGroups.ts`),
 * komen de initialen van de achternaam erbij: "Noa VH". Van 28 tot 29 december 2026 stonden die
 * er altijd, en dat vond een lid te anoniem voor mensen die je kent (intake #77).
 */

export type NamedPerson = { id: string; name: string | null | undefined };

/** `fullName`: om te tonen bij een tik op de naam; `null` bij wie je niet uit een groep of als vriend kent. */
export type VisitorName = { name: string; fullName: string | null };

/**
 * De naam van iemand zoals één lid hem ziet. `known`: dit lid kende de persoon al (hij kreeg
 * het bericht), ook als die intussen uit de groep stapte.
 */
export type VisitorNames = (viewerId: string, person: NamedPerson, fallback: string, known?: boolean) => VisitorName;

function wordsOf(name: string | null | undefined): string[] {
  return (name ?? "").trim().split(/\s+/).filter(Boolean);
}

/** Om voornamen te vergelijken: "stan" en "Stan" zijn dezelfde. */
export function firstNameKey(name: string | null | undefined): string {
  return (wordsOf(name)[0] ?? "").normalize("NFC").toLowerCase();
}

function initialsOf(name: string | null | undefined): string {
  return wordsOf(name)
    .slice(1)
    .map((word) => word.match(/\p{L}/u)?.[0]?.toUpperCase() ?? "")
    .join("");
}

/** De naam van `person` tussen `others`. Zijn ook de initialen gelijk, dan is het de volledige naam. */
export function shortNameAmong(person: NamedPerson, others: Iterable<NamedPerson>, fallback: string): string {
  const words = wordsOf(person.name);
  if (words.length === 0) return fallback;
  const key = firstNameKey(person.name);
  const namesakes = [...others].filter((other) => other.id !== person.id && firstNameKey(other.name) === key);
  const initials = initialsOf(person.name);
  if (namesakes.length === 0 || !initials) return words[0];
  if (namesakes.some((other) => initialsOf(other.name) === initials)) return words.join(" ");
  return `${words[0]} ${initials}`;
}

/**
 * "M.V.I." voor Maxime Van Insberghe: op Heel Leuven, waar iedereen elkaars gebouwen ziet en niemand
 * met zijn naam staat. Elk woord telt, ook "van". Zonder naam: "?".
 */
export function dottedInitials(name: string | null | undefined): string {
  const letters = wordsOf(name).flatMap((word) => word.match(/\p{L}/u)?.[0]?.toUpperCase() ?? []);
  return letters.length > 0 ? `${letters.join(".")}.` : "?";
}
