/**
 * De rollen op de studentendiscord die een lid zelf kiest op /discord. De site
 * bewaart codes; de bot zoekt de rol op naam, zodat dezelfde code op de
 * testserver en op de echte server werkt. Hernoem je een rol op Discord, pas dan
 * ook de naam hier aan.
 */
import type { StudyProgrammeValue, StudyYearValue } from "@/lib/profile";

export const VERIFIED_ROLE_NAME = "Geverifieerd";

export type DiscordRoleGroup = "year" | "programme" | "package" | "interest" | "colour";
/** `detail` staat enkel op de site, naast de naam van de rol. */
type CatalogRole = { group: DiscordRoleGroup; name: string; detail?: string };

export const DISCORD_ROLES = {
  BA1: { group: "year", name: "1ste bachelor" },
  BA2: { group: "year", name: "2de bachelor" },
  BA3: { group: "year", name: "3de bachelor" },
  MASTER: { group: "year", name: "Master" },
  ALUMNI: { group: "year", name: "Alumni" },
  BIRA: { group: "programme", name: "BIRA" },
  BMT: { group: "programme", name: "BMT" },
  BWK: { group: "programme", name: "BWK" },
  CIT: { group: "programme", name: "CIT" },
  CW: { group: "programme", name: "CW" },
  ELT: { group: "programme", name: "ELT" },
  MTM: { group: "programme", name: "MTM" },
  WTK: { group: "programme", name: "WTK" },
  WIT: { group: "programme", name: "WIT" },
  AI: { group: "programme", name: "AI" },
  MAI: { group: "programme", name: "MAI" },
  CYBER: { group: "programme", name: "Cybersecurity" },
  DH: { group: "programme", name: "Digital Humanities" },
  ENERGIE: { group: "programme", name: "Energie" },
  MOBILITEIT: { group: "programme", name: "Mobiliteit" },
  NANO: { group: "programme", name: "Nano" },
  // Opent elk vakkanaal; ook voor wie al lid was zonder jaar of richting.
  ALLES: { group: "programme", name: "Alle vakken" },
  PAKKET_A: { group: "package", name: "Keuzepakket A", detail: "AI for Biomedical Data Analysis, Chemische reactorkunde" },
  PAKKET_B: { group: "package", name: "Keuzepakket B", detail: "Elektrische energie en aandrijvingen, Energieconversie" },
  PAKKET_C: { group: "package", name: "Keuzepakket C", detail: "Gegevensbanken, Ontwerp en theorie van algoritmen" },
  PAKKET_D: { group: "package", name: "Keuzepakket D", detail: "Biomaterials, Kunststoffen, Materialen (micro-elektronica, duurzaam)" },
  PAKKET_E: { group: "package", name: "Keuzepakket E", detail: "Motion and Vibrations, Decision Making" },
  PAKKET_F: { group: "package", name: "Keuzepakket F", detail: "Decision Making, Traffic Flow Operations and Control" },
  PAKKET_G: { group: "package", name: "Keuzepakket G", detail: "Halfgeleidercomponenten, Quantum en Semiconductor Physics" },
  PAKKET_H: { group: "package", name: "Keuzepakket H", detail: "Modulair programmeren, Numerieke benadering" },
  GAMING: { group: "interest", name: "Gaming" },
  MUZIEK: { group: "interest", name: "Muziek" },
  FINANCE: { group: "interest", name: "Finance" },
  TECH: { group: "interest", name: "Tech" },
  JOBS: { group: "interest", name: "Jobs & bedrijven" },
  ERASMUS: { group: "interest", name: "Erasmus" },
  STUDIEKEUZE: { group: "interest", name: "Studiekeuze" },
  BURGIECLAN: { group: "interest", name: "Ideeën voor Burgieclan" },
  CYAAN: { group: "colour", name: "Appelblauwzeegroen" },
  LICHTBLAUW: { group: "colour", name: "Lichtblauw" },
  DONKERBLAUW: { group: "colour", name: "Donkerblauw" },
  LICHTGROEN: { group: "colour", name: "Lichtgroen" },
  DONKERGROEN: { group: "colour", name: "Donkergroen" },
  LICHTROOD: { group: "colour", name: "Lichtrood" },
  DONKERROOD: { group: "colour", name: "Donkerrood" },
  ROZE: { group: "colour", name: "Roze" },
} as const satisfies Record<string, CatalogRole>;

export type DiscordRoleCode = keyof typeof DISCORD_ROLES;
export const DISCORD_ROLE_CODES = Object.keys(DISCORD_ROLES) as DiscordRoleCode[];

export function isDiscordRoleCode(value: string): value is DiscordRoleCode {
  return Object.hasOwn(DISCORD_ROLES, value);
}

const YEAR_ROLE: Record<StudyYearValue, DiscordRoleCode> = {
  BACHELOR_1: "BA1",
  BACHELOR_2: "BA2",
  BACHELOR_3: "BA3",
  MASTER_1: "MASTER",
  MASTER_2: "MASTER",
};

/** Richtingen zonder eigen rol op Discord ontbreken. */
const PROGRAMME_ROLE: Partial<Record<StudyProgrammeValue, DiscordRoleCode>> = {
  ARCHITECTURE: "BIRA",
  BIOMEDICAL: "BMT",
  CIVIL: "BWK",
  CHEMICAL: "CIT",
  COMPUTER_SCIENCE: "CW",
  CYBERSECURITY: "CYBER",
  DIGITAL_HUMANITIES: "DH",
  ELECTRICAL: "ELT",
  ENERGY: "ENERGIE",
  ARTIFICIAL_INTELLIGENCE: "AI",
  MATERIALS: "MTM",
  MOBILITY_SUPPLY_CHAIN: "MOBILITEIT",
  NANO: "NANO",
  MATHEMATICAL: "WIT",
  MECHANICAL: "WTK",
};

/** Wat vooraf aangevinkt staat, uit het VTK-account. Het lid mag er rollen bij kiezen. */
export function suggestedRoles(account: {
  studyYears: readonly StudyYearValue[];
  studyProgrammes: readonly StudyProgrammeValue[];
}): DiscordRoleCode[] {
  const codes = [
    ...account.studyYears.map((year) => YEAR_ROLE[year]),
    ...account.studyProgrammes.map((programme) => PROGRAMME_ROLE[programme]),
  ];
  return [...new Set(codes.filter((code): code is DiscordRoleCode => code !== undefined))];
}

/** Enkel gekende codes, zonder dubbels, en hoogstens één kleur. */
export function cleanRoleChoice(values: readonly string[]): DiscordRoleCode[] {
  const codes = [...new Set(values.filter(isDiscordRoleCode))];
  const colour = codes.find((code) => DISCORD_ROLES[code].group === "colour");
  return codes.filter((code) => DISCORD_ROLES[code].group !== "colour" || code === colour);
}

export function codesForRoleNames(names: readonly string[]): DiscordRoleCode[] {
  return DISCORD_ROLE_CODES.filter((code) => names.includes(DISCORD_ROLES[code].name));
}

/**
 * Wat het lid aanvinkte, plus wat er sinds het laden van de pagina bijkwam (rollen
 * die de bot net van Discord overnam). Die zag het lid niet, dus die gaan niet weg.
 */
export function mergeRoleChoice(picked: readonly string[], stored: readonly string[], shown: readonly string[]): DiscordRoleCode[] {
  return cleanRoleChoice([...picked, ...stored.filter((code) => !shown.includes(code))]);
}

/** De volledige stand voor de bot: wat het lid hoort te hebben, en wat van de site weg moet. */
export function rolePayload(verified: boolean, chosen: readonly DiscordRoleCode[], channels: readonly string[] = []) {
  const add = verified ? [VERIFIED_ROLE_NAME, ...chosen.map((code) => DISCORD_ROLES[code].name)] : [];
  const all = [VERIFIED_ROLE_NAME, ...DISCORD_ROLE_CODES.map((code) => DISCORD_ROLES[code].name)];
  return { add, remove: all.filter((name) => !add.includes(name)), channels: verified ? [...channels] : [] };
}
