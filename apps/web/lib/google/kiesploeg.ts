/**
 * Pure hulpfuncties voor de kiesploeg: een geplakte ledenlijst lezen, de CSV
 * voor de recipient address map, en de namen van de categorie en de OU.
 *
 * Geen `server-only`: getest in `test/kiesploegGoogle.test.ts`. Zie
 * docs/design-decisions.md, "Kiesploegaccounts zonder Gmail".
 */

const EMAIL = /[^\s<>(),;:"'[\]]+@[^\s<>(),;:"'[\]]+\.[a-z]{2,}/gi;
/** KU Leuven-nummers: r (student), u (personeel), en de zeldzamere b, c, m, q. */
const R_NUMBER = /\b[rubcmq]\d{7}\b/gi;

export type ParsedMemberLine = {
  /** De regel zoals ze geplakt werd, om op het scherm terug te tonen. */
  line: string;
  rNumbers: string[];
  /** Alle mailadressen op de regel, in kleine letters. */
  emails: string[];
  /** Wat overblijft na de nummers en de adressen: de naam, of leeg. */
  name: string;
};

/**
 * Leest een geplakte lijst, één persoon per regel, zoals ze uit een rekenblad
 * of een Google-formulier komt: `r0123456`, `Jan Peeters`,
 * `Jan Peeters <jan@gmail.com>`, `r0123456	jan.peeters@student.kuleuven.be	jan@gmail.com`.
 * De volgorde van de kolommen maakt niet uit; tabs, komma's en puntkomma's
 * scheiden ze.
 *
 * Wat een adres van de site is en wat het privéadres, beslist pas
 * `resolveMemberLines`: dat weet enkel de database.
 */
export function parseMemberLines(text: string): ParsedMemberLine[] {
  const out: ParsedMemberLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const emails = [...new Set((line.match(EMAIL) ?? []).map((e) => e.toLowerCase()))];
    const rNumbers = [...new Set((line.match(R_NUMBER) ?? []).map((r) => r.toLowerCase()))];
    const name = line
      .replace(EMAIL, " ")
      .replace(R_NUMBER, " ")
      .replace(/[<>()"[\]\t,;|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    // Een kopregel uit een rekenblad ("Naam	r-nummer	mail") is geen persoon.
    if (emails.length === 0 && rNumbers.length === 0 && isHeaderLine(name)) continue;
    out.push({ line, rNumbers, emails, name });
  }
  return out;
}

function isHeaderLine(name: string): boolean {
  const words = name.toLowerCase().split(" ");
  const header = new Set(["naam", "name", "voornaam", "achternaam", "r-nummer", "rnummer", "email", "e-mail", "mail", "privé", "prive", "post"]);
  return words.length > 0 && words.every((w) => header.has(w));
}

/**
 * Het privéadres op een regel: een adres dat van geen lid van de site is en
 * niet op het eigen domein staat. Staan er meer, dan wint een adres dat niet
 * van de KU Leuven is: een studentenadres dat (nog) niet het adres op de site
 * is, is zelden waar iemand zijn mail wil.
 */
export function pickPrivateAddress(
  emails: readonly string[],
  own: ReadonlySet<string>,
  domain: string,
): string | null {
  const suffix = `@${domain.replace(/^@/, "").toLowerCase()}`;
  const candidates = emails.filter((e) => !own.has(e) && !e.endsWith(suffix));
  return candidates.find((e) => !/kuleuven\.be$/.test(e)) ?? candidates[0] ?? null;
}

/** Vergelijkt namen zonder hoofdletters, accenten of dubbele spaties. */
export function sameName(a: string, b: string): boolean {
  const norm = (v: string) =>
    v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return norm(a) === norm(b);
}

export type AddressMapRow = {
  /** Het @vtk.be-account in de OU zonder Gmail. */
  account: string;
  /** Het privéadres; `null` = er is er nog geen, en dan hoort het niet in het bestand. */
  forwardTo: string | null;
};

/**
 * De regels voor de recipient address map van de OU van de ploeg, één per
 * account: `jan.peeters@vtk.be, jan@gmail.com`. Zonder kopregel: in de Admin
 * console plak je de inhoud in het vak met de mappings, en een kopregel zou
 * daar een ongeldige mapping zijn.
 *
 * Gesorteerd, zodat twee keer downloaden twee keer hetzelfde bestand geeft.
 */
export function addressMapCsv(rows: AddressMapRow[]): string {
  const lines = rows
    .filter((row): row is { account: string; forwardTo: string } => Boolean(row.forwardTo))
    .map((row) => `${row.account.toLowerCase()}, ${row.forwardTo.toLowerCase()}`)
    .sort((a, b) => a.localeCompare(b));
  return lines.length ? `${lines.join("\r\n")}\r\n` : "";
}

/**
 * De subcategorie van een ploeg onder "Kiesploegen": "Kiesploeg Epsilon" wordt
 * "Epsilon", zodat het overzicht niet "Kiesploegen › Kiesploeg Epsilon" toont.
 */
export function kiesploegCategoryName(formalName: string): string {
  const stripped = formalName.replace(/^\s*kiesploeg\s+/i, "").trim();
  return stripped || formalName.trim();
}

/** De naam van de hoofdcategorie van alle kiesploegen. */
export const KIESPLOEG_ROOT_CATEGORY = "Kiesploegen";

/** Het voorstel voor de OU van een nieuwe ploeg: "/Kiesploeg Epsilon". */
export function defaultOrgUnitPath(formalName: string): string {
  return `/${formalName.trim()}`;
}

/**
 * Een OU-pad zoals de Directory API het verwacht: begint met "/", geen lege
 * stukken, niet de wortel zelf (daar staan de volwaardige accounts). Geeft het
 * genormaliseerde pad terug, of `null` wanneer het niet bruikbaar is.
 */
export function normaliseOrgUnitPath(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  if (path === "/" || path.split("/").slice(1).some((part) => !part.trim())) return null;
  return path;
}
