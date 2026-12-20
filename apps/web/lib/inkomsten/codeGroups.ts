/**
 * Het overzicht van /admin/inkomsten per hoofdrekening: alle regels met
 * dezelfde hoofdrekening ("700120" en "700120 12002") samen op één rij, met de
 * regels zelf eronder om open te klappen. Beheer vroeg het in december 2026:
 * wie wil zien wat alle activiteiten samen opbrachten, telde anders zelf een
 * rij per subcode op.
 *
 * Enkel voor het scherm. Het blad voor de boekhouder en het controlebestand
 * houden een regel per code, want daar boekt de boekhouder op. Het groeperen
 * telt ook niets opnieuw: het telt de rijen van `computeIncomeOverview` op,
 * en die rekent met `quarterLineKey`. Zo is een groep exact de som van haar
 * regels in het blad, en verandert het totaal niet.
 */
import { postName } from "./labels";
import { INCOME_SOURCES, type OverviewCodeRow, type OverviewLine, type SourceAmounts } from "./overview";

/** De hoofdrekening van een code: "700120 12002" wordt "700120"; een hoofdrekening blijft zichzelf. */
export function mainCodeOf(code: string): string {
  return code.split(" ")[0];
}

export type OverviewCodeGroup = OverviewLine & {
  /** De hoofdrekening. */
  code: string;
  /** De naam van de hoofdrekening, zoals de kolom Post in het kwartaalblad (`postName`). */
  name: string;
  /**
   * De regels van het kwartaalblad onder deze hoofdrekening, in de volgorde van
   * het register, elk met de eigen naam van haar code ("Cantussen"): daaraan
   * herken je de subcode.
   */
  rows: OverviewCodeRow[];
};

function zero(): SourceAmounts {
  return Object.fromEntries(INCOME_SOURCES.map((source) => [source, 0])) as SourceAmounts;
}

/** Wat de groepering van het register weet. */
export type CodeRegister = {
  /** De naam van een code in het register; undefined als ze er niet (meer) in staat. */
  nameOf: (code: string) => string | undefined;
  /** De plaats van een code in het register; undefined als ze er niet (meer) in staat. */
  rankOf: (code: string) => number | undefined;
};

/**
 * @param rows de coderijen van `computeIncomeOverview`: al in de volgorde van
 *   het register, met de naam op de transactie (niet die van `postName`).
 */
export function groupOverviewCodes(rows: readonly OverviewCodeRow[], { nameOf, rankOf }: CodeRegister): OverviewCodeGroup[] {
  const groups = new Map<string, OverviewCodeGroup>();
  for (const row of rows) {
    const main = mainCodeOf(row.code);
    let group = groups.get(main);
    if (!group) {
      group = { code: main, name: "", bySource: zero(), total: 0, count: 0, rows: [] };
      groups.set(main, group);
    }
    group.rows.push({ ...row, name: nameOf(row.code) || row.name || row.code });
    for (const source of INCOME_SOURCES) group.bySource[source] += row.bySource[source];
    group.total += row.total;
    group.count += row.count;
  }

  // De volgorde hangt aan de hoofdrekening zelf, niet aan haar eerste regel:
  // zonder betalingen op de hoofdrekening en met subcodes die niet meer in het
  // register staan, zou die regel achteraan staan en de groep met haar.
  const known = [...groups.keys()]
    .flatMap((code) => {
      const rank = rankOf(code);
      return rank === undefined ? [] : [{ code, rank }];
    })
    .sort((a, b) => compareCodes(a.code, b.code));
  const position = (code: string): number => {
    const rank = rankOf(code);
    if (rank !== undefined) return rank;
    // Een hoofdrekening die niet (meer) in het register staat, staat waar haar
    // nummer haar zet: net voor de eerstvolgende hoofdrekening die er wel in
    // staat, en anders achteraan.
    const next = known.find((other) => compareCodes(other.code, code) > 0);
    return next ? next.rank - 0.5 : Number.MAX_SAFE_INTEGER;
  };

  return [...groups.values()]
    .map((group) => ({ group, position: position(group.code) }))
    .sort((a, b) => a.position - b.position || compareCodes(a.group.code, b.group.code))
    .map(({ group }) => {
      // Staat de hoofdrekening niet in het register, dan de naam zoals de rij
      // hem had zonder groep: die van de hoofdrekening als regel, of van de
      // enige subcode. Twee subcodes delen geen naam.
      const own = group.rows.find((row) => row.code === group.code) ?? (group.rows.length === 1 ? group.rows[0] : null);
      return { ...group, name: postName(group.code, own?.name ?? null, nameOf) };
    });
}

/** Op nummer: "90000" voor "700100", ook als een code korter is. */
function compareCodes(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

/**
 * Of een groep iets heeft om open te klappen: een subcode. Een hoofdrekening
 * met enkel zichzelf blijft een gewone rij.
 */
export function hasSubcodes(group: Pick<OverviewCodeGroup, "code" | "rows">): boolean {
  return group.rows.some((row) => row.code !== group.code);
}
