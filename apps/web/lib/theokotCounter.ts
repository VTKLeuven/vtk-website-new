/**
 * De pure regels van de balie-pc: wie er aan de balie staat, op wiens naam een
 * afhaling komt, en wie ze mag terugdraaien. De cookie, de database en de
 * sessie staan in {@link ./theokotCounter-server}.
 *
 * Aan de balie staat altijd één van twee: een ingelogd account met
 * `theokot.pickup`, of een pc die als balie gekoppeld is en waar niemand met dat
 * recht ingelogd is. Shifters melden zich niet aan (zie docs/design-decisions.md,
 * "Afhaalbalie: de balie-pc"), dus wat de pc doet, staat op naam van de pc.
 */

export type CounterActor =
  | { kind: "user"; userId: string; name: string; manage: boolean }
  | { kind: "device"; deviceId: string; label: string };

/** Wie een afhaling of bonnetjesafboeking registreerde, zoals het in de database staat. */
export type CounterRecordedBy = {
  userId: string | null;
  deviceId: string | null;
};

/** De kolommen voor een nieuwe registratie: nooit allebei gezet. */
export function counterRecordedBy(actor: CounterActor): CounterRecordedBy {
  return actor.kind === "user"
    ? { userId: actor.userId, deviceId: null }
    : { userId: null, deviceId: actor.deviceId };
}

/**
 * Of deze actor een registratie als de zijne mag behandelen, bv. om een
 * afhaling terug te draaien. Een account enkel zijn eigen; de balie-pc enkel wat
 * de pc zelf registreerde, dus niet wat een ingelogde Theokotter er eerder deed.
 */
export function isRecordedBy(recorded: CounterRecordedBy, actor: CounterActor): boolean {
  return actor.kind === "user"
    ? recorded.userId === actor.userId
    : recorded.deviceId === actor.deviceId;
}

/** Zoals de pc in de auditlog staat: geen lid, dus een herkenbare naam ervoor. */
export function counterDeviceAuditName(label: string): string {
  return `Balie-pc: ${label}`;
}

export const COUNTER_LABEL_MAX = 60;
export const COUNTER_LABEL_DEFAULT = "Pc in de Theokot";

/** De naam die bij het koppelen ingegeven werd: getrimd, zonder lege waarde. */
export function normalizeCounterLabel(raw: unknown): string {
  const label = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  return (label || COUNTER_LABEL_DEFAULT).slice(0, COUNTER_LABEL_MAX);
}
