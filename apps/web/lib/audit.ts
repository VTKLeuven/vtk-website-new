import * as Sentry from "@sentry/nextjs";
import { prisma } from "@vtk/db";
import { getActualSession } from "@/lib/session";

/**
 * Adminlogboek: wie deed wat in de admin.
 *
 * Eén regel per wijzigende beheerdersactie, te lezen in /admin/it/logboek. Het
 * is bewust een logboek en geen archief: regels ouder dan
 * {@link AUDIT_RETENTION_DAYS} worden gesnoeid.
 *
 * Wat wel: alles wat iemand anders' data of de site verandert (aanmaken,
 * wijzigen, verwijderen, toegang geven, publiceren, versturen).
 * Wat niet: leesacties, exports, testknoppen, en zelfbediening van een lid voor
 * zichzelf (eigen profiel, eigen dashboardtegels, eigen reservatie). Die zeggen
 * niets over wie in het beheer iets veranderde en zouden het logboek verzuipen.
 */

/** Hoe lang een regel bewaard blijft. */
export const AUDIT_RETENTION_DAYS = 30;

/**
 * Het werkwoord van de actie. Union, zodat een typo een compile-error is (zoals
 * bij `Permission`).
 */
export const AUDIT_ACTIONS = {
  create: { nl: "Aangemaakt", en: "Created" },
  update: { nl: "Gewijzigd", en: "Changed" },
  delete: { nl: "Verwijderd", en: "Deleted" },
  reorder: { nl: "Herschikt", en: "Reordered" },
  publish: { nl: "Gepubliceerd", en: "Published" },
  grant: { nl: "Toegang gegeven", en: "Access granted" },
  revoke: { nl: "Toegang ingetrokken", en: "Access revoked" },
  import: { nl: "Geïmporteerd", en: "Imported" },
  send: { nl: "Verstuurd", en: "Sent" },
  cancel: { nl: "Geannuleerd", en: "Cancelled" },
  refund: { nl: "Terugbetaald", en: "Refunded" },
  sync: { nl: "Gesynchroniseerd", en: "Synced" },
  // Een poging die de server tegenhield en die je achteraf wil kunnen nalezen,
  // zoals een praesidiumlid dat in Theokot met bonnetjes probeerde te betalen.
  refuse: { nl: "Geweigerd", en: "Refused" },
} as const;

export type AuditAction = keyof typeof AUDIT_ACTIONS;

/**
 * Het soort onderwerp. `group` is de admin-tab waar de actie thuishoort; die
 * groepering vult het filter in het logboek, zodat je "alles van Tickets" kan
 * bekijken zonder tien soorten aan te vinken.
 */
export const AUDIT_ENTITIES = {
  // Ledenbeheer
  user: { nl: "Gebruiker", en: "User", group: "users" },
  discordBan: { nl: "Discord-ban", en: "Discord ban", group: "users" },
  membership: { nl: "Postlidmaatschap", en: "Post membership", group: "users" },
  // Het lidmaatschap van de kring zelf, per academiejaar. Bewust een andere
  // naam dan `membership` hierboven: dat is een post in een werkingsjaar.
  vtkMembership: { nl: "Lidmaatschap", en: "Membership", group: "users" },
  honoraryMember: { nl: "Erelid", en: "Honorary member", group: "users" },
  post: { nl: "Post", en: "Post", group: "users" },
  postTask: { nl: "Taak van een post", en: "Post task", group: "users" },
  werkgroep: { nl: "Werkgroep", en: "Werkgroep", group: "users" },
  jaarwerking: { nl: "Jaarwerking", en: "Yearly event", group: "users" },
  poc: { nl: "POC", en: "POC", group: "users" },
  role: { nl: "Rol", en: "Role", group: "roles" },
  rolePermission: { nl: "Rolrecht", en: "Role permission", group: "roles" },
  roleAssignment: { nl: "Roltoewijzing", en: "Role assignment", group: "roles" },

  // Website
  headerTab: { nl: "Header-item", en: "Header item", group: "content" },
  page: { nl: "Pagina", en: "Page", group: "pages" },
  pageAsset: { nl: "Paginabijlage", en: "Page download", group: "pages" },
  announcement: { nl: "Aankondiging", en: "Announcement", group: "home" },
  newsPost: { nl: "Nieuwsbericht", en: "News post", group: "home" },
  news: { nl: "Nieuws", en: "News", group: "home" },
  home: { nl: "Homepagina", en: "Homepage", group: "home" },
  urenloop: { nl: "24 urenloop", en: "24-hour run", group: "home" },
  linkPage: { nl: "Linktree", en: "Linktree", group: "home" },
  partner: { nl: "Partner", en: "Partner", group: "home" },
  shortLink: { nl: "Verkorte link", en: "Short link", group: "shortlinks" },
  appLinks: { nl: "Links naar de app", en: "App links", group: "home" },
  spelLineup: { nl: "Spelletjes in de app", en: "Games in the app", group: "home" },
  spelFeatured: { nl: "Uitgelicht spel in de app", en: "Featured game in the app", group: "home" },
  studyAllLeuven: { nl: "Heel Leuven in Blokken", en: "All of Leuven in Blokken", group: "home" },
  studyBuildingLocks: { nl: "Vergrendelde gebouwen in Blokken", en: "Locked buildings in Blokken", group: "home" },
  studyEasterEggs: { nl: "Easter eggs in Blokken", en: "Easter eggs in Blokken", group: "home" },
  appRelease: { nl: "App-release", en: "App release", group: "home" },
  appReleaseSettings: { nl: "Instelling app releases", en: "App release setting", group: "home" },
  media: { nl: "Mediapagina", en: "Media page", group: "media" },
  photoAlbum: { nl: "Fotoalbum", en: "Photo album", group: "media" },
  photoAlbumShareLink: { nl: "Privélink naar een album", en: "Private album link", group: "media" },
  dashboardTile: { nl: "Dashboardtegel", en: "Dashboard tile", group: "dashboard" },

  // Evenementen
  calendarEvent: { nl: "Evenement", en: "Event", group: "calendar" },
  calendarCategory: { nl: "Kalendercategorie", en: "Calendar category", group: "calendar" },
  discordWebhook: { nl: "Discord-webhook", en: "Discord webhook", group: "calendar" },
  pocPoll: { nl: "POC-peiling", en: "POC poll", group: "users" },
  ticketEvent: { nl: "Ticketevenement", en: "Ticket event", group: "tickets" },
  ticketType: { nl: "Tickettype", en: "Ticket type", group: "tickets" },
  ticketQuestion: { nl: "Ticketvraag", en: "Ticket question", group: "tickets" },
  ticketGate: { nl: "Scanpoort", en: "Scan gate", group: "tickets" },
  ticketAccess: { nl: "Ticketbeheerder", en: "Ticket manager", group: "tickets" },
  ticketOrder: { nl: "Ticketbestelling", en: "Ticket order", group: "tickets" },
  ticketDesign: { nl: "Ticketontwerp", en: "Ticket design", group: "tickets" },
  ticketTerms: { nl: "Ticketvoorwaarden", en: "Ticket terms", group: "tickets" },
  ticketVenue: { nl: "Vaste locatie", en: "Venue", group: "tickets" },
  ticketScanDevice: { nl: "Scantoestel", en: "Scan device", group: "tickets" },
  ticketTemplate: { nl: "Ticketsjabloon", en: "Ticket template", group: "tickets" },

  // Formulieren
  form: { nl: "Formulier", en: "Form", group: "forms" },
  formField: { nl: "Formuliervraag", en: "Form field", group: "forms" },
  formSection: { nl: "Formuliersectie", en: "Form section", group: "forms" },
  formAccess: { nl: "Formulierbeheerder", en: "Form manager", group: "forms" },
  formEntry: { nl: "Inzending", en: "Entry", group: "forms" },
  formMailing: { nl: "Formuliermailing", en: "Form mailing", group: "forms" },

  // Werking
  shift: { nl: "Shift", en: "Shift", group: "shift" },
  shiftReward: { nl: "Shiftbonnetje", en: "Shift voucher", group: "shift" },
  shiftTemplate: { nl: "Shiftsjabloon", en: "Shift template", group: "shift" },
  shiftManual: { nl: "Manuele shift", en: "Manual shift", group: "shift" },
  praesidiumShiftList: { nl: "Shiftenlijst praesidium", en: "Praesidium shift list", group: "shift" },
  praesidiumShiftAlias: { nl: "Bijnaam op shiftenlijsten", en: "Shift list nickname", group: "shift" },
  praesidiumShiftNecessity: { nl: "Noodzakelijke shift", en: "Shift taken out of necessity", group: "shift" },
  praesidiumShiftOwnPostApproval: { nl: "Shift bij eigen post", en: "Shift at own post", group: "shift" },
  theokotSession: { nl: "Theokotsessie", en: "Theokot session", group: "theokot" },
  theokotProduct: { nl: "Theokotproduct", en: "Theokot product", group: "theokot" },
  theokotOrder: { nl: "Theokotbestelling", en: "Theokot order", group: "theokot" },
  theokotBan: { nl: "Theokotban", en: "Theokot ban", group: "theokot" },
  theokotDuty: { nl: "Verantwoordelijke Theokot", en: "Theokot duty", group: "theokot" },
  theokotSettings: { nl: "Theokotinstelling", en: "Theokot setting", group: "theokot" },
  theokotRental: { nl: "Theokotverhuur", en: "Theokot rental", group: "theokot" },
  theokotRentalContract: { nl: "Huurcontract Theokot", en: "Theokot rental contract", group: "theokot" },
  theokotRentalSettings: { nl: "Instelling Theokotverhuur", en: "Theokot rental setting", group: "theokot" },
  theokotDishwash: { nl: "Afwasbeurt Theokot", en: "Theokot washing-up", group: "theokot" },
  theokotCounterDevice: { nl: "Balie-pc Theokot", en: "Theokot counter PC", group: "theokot" },
  meeting: { nl: "Vergadering", en: "Meeting", group: "meetings" },
  meetingReservation: { nl: "Broodjesreservatie", en: "Sandwich reservation", group: "meetings" },
  lesbezoek: { nl: "Lesbezoek", en: "Classroom visit", group: "lesbezoeken" },
  lesbezoekOrganisation: { nl: "Lesbezoekorganisatie", en: "Classroom-visit organisation", group: "lesbezoeken" },
  lesbezoekPeculiarity: { nl: "Bijzonderheid lesbezoeken", en: "Classroom-visit note", group: "lesbezoeken" },
  lesbezoekScheduledMail: { nl: "Geplande lesbezoekmail", en: "Scheduled classroom-visit email", group: "lesbezoeken" },
  lesbezoekSettings: { nl: "Lesbezoekeninstelling", en: "Classroom-visit setting", group: "lesbezoeken" },
  palPlusCourse: { nl: "PAL+-vak", en: "PAL+ course", group: "palPlus" },
  palPlusTag: { nl: "PAL+-tag", en: "PAL+ tag", group: "palPlus" },
  // De dagdelen bestaan niet meer (oktober 2026); de naam blijft voor de oude regels in de auditlog.
  palPlusDaypart: { nl: "PAL+-dagdeel", en: "PAL+ part of day", group: "palPlus" },
  palPlusRequest: { nl: "PAL+-aanvraag", en: "PAL+ request", group: "palPlus" },
  palPlusSession: { nl: "PAL+-sessie", en: "PAL+ session", group: "palPlus" },
  piano: { nl: "Piano", en: "Piano", group: "piano" },
  pianoReservation: { nl: "Pianoreservatie", en: "Piano reservation", group: "piano" },
  mailinglists: { nl: "Mailinglijsten", en: "Mailing lists", group: "mailinglists" },
  alumniContact: { nl: "Alumnicontact", en: "Alumni contact", group: "alumni" },
  logistiek: { nl: "Uitleendienst", en: "Equipment rental", group: "logistiek" },
  expense: { nl: "Rekening", en: "Expense", group: "expenses" },
  cashRegister: { nl: "Kassa", en: "Cash register", group: "cashRegisters" },
  cashRegisterSettings: { nl: "Kassa-instelling", en: "Cash register setting", group: "cashRegisters" },
  collectGoOrder: { nl: "Collect&Go-bestelling", en: "Collect&Go order", group: "collectgo" },
  collectGoReceipt: { nl: "Collect&Go-kasticket", en: "Collect&Go receipt", group: "collectgo" },
  collectGoConnection: { nl: "Verbinding met Xtra", en: "Xtra connection", group: "collectgo" },
  permanentCashEntry: { nl: "Vaste kassa", en: "Permanent cash register", group: "cashRegisters" },
  cashBookEntry: { nl: "Kasboek Beheer", en: "Administration cash book", group: "cashRegisters" },
  accountingCode: { nl: "Boekhoudcode", en: "Accounting code", group: "accounting" },
  incomeImport: { nl: "Export online inkomsten", en: "Online income export", group: "accounting" },
  incomeTransaction: { nl: "Online inkomsten", en: "Online income", group: "accounting" },
  incomeChannel: { nl: "Kanaal online inkomsten", en: "Online income channel", group: "accounting" },
  incomeNameRule: { nl: "Onthouden tekst online inkomsten", en: "Remembered online income text", group: "accounting" },
  incomeBankStatement: { nl: "Bankafschrift (online inkomsten)", en: "Bank statement (online income)", group: "accounting" },
  incomeTransfer: { nl: "Overschrijving (online inkomsten)", en: "Transfer (online income)", group: "accounting" },
  incomeChannelLending: { nl: "Uitlening van een toestel (online inkomsten)", en: "Device lending (online income)", group: "accounting" },
  incomePeriod: { nl: "Periode online inkomsten", en: "Online income period", group: "accounting" },
  incomeSettings: { nl: "Instelling online inkomsten", en: "Online income setting", group: "accounting" },
  incomePayout: { nl: "Mollie-uitbetaling", en: "Mollie payout", group: "accounting" },
  boSettings: { nl: "Instelling Bestuursorgaan", en: "Board meeting setting", group: "bestuursorgaan" },
  boPostAlias: { nl: "Postnaam in BO-bestanden", en: "Post name in board files", group: "bestuursorgaan" },
  boDocument: { nl: "Budget of resultaat", en: "Budget or result", group: "bestuursorgaan" },
  boBudget: { nl: "Budget op de site", en: "Budget on the site", group: "bestuursorgaan" },
  vaultItem: { nl: "Kluiswachtwoord", en: "Vault password", group: "vault" },
  mailGroup: { nl: "Groepsadres", en: "Group address", group: "google" },
  mailGroupCategory: { nl: "Categorie van groepsadressen", en: "Group address category", group: "google" },
  kiesploeg: { nl: "Kiesploeg", en: "Kiesploeg", group: "google" },
  googleAlias: { nl: "Alias", en: "Alias", group: "google" },
  chatSpace: { nl: "Chatruimte", en: "Chat space", group: "google" },
  werkgroepAccount: { nl: "Werkgroepaccount", en: "Work group account", group: "google" },
  vaultPost: { nl: "Kluiskoppeling", en: "Vault link", group: "vault" },
  vaultAccess: { nl: "Kluistoegang", en: "Vault access", group: "vault" },
  vaultAccount: { nl: "Kluisaccount", en: "Vault account", group: "vault" },

  // IT
  doorAccess: { nl: "Deurtoegang", en: "Door access", group: "door" },
  fakscanner: { nl: "Fakscanner", en: "Fakscanner", group: "fakscanner" },
  ssoClient: { nl: "SSO-client", en: "SSO client", group: "sso" },
  ssoPermission: { nl: "SSO-recht", en: "SSO permission", group: "sso" },
  itConfig: { nl: "IT-configuratie", en: "IT configuration", group: "it" },
  examRecall: { nl: "Wat vroegen ze? (examenvragen)", en: "What did they ask? (exam questions)", group: "it" },
  urenloopDownload: { nl: "24UL-app downloadlijst", en: "24UL app download list", group: "it" },
  appPush: { nl: "Pushbericht", en: "Push notification", group: "it" },
  websiteFeedback: { nl: "Websitefeedback", en: "Website feedback", group: "it" },
  storageCleanup: { nl: "Opruiming van de bucket", en: "Storage cleanup", group: "it" },
} as const;

export type AuditEntity = keyof typeof AUDIT_ENTITIES;

/** De tabgroepen, in de volgorde waarin het filter ze toont. */
export const AUDIT_GROUPS = {
  users: { nl: "Leden & posten", en: "Members & posts" },
  roles: { nl: "Rollen", en: "Roles" },
  content: { nl: "Menustructuur", en: "Menu structure" },
  pages: { nl: "Pagina's", en: "Pages" },
  home: { nl: "Homepagina", en: "Homepage" },
  shortlinks: { nl: "Verkorte links", en: "Short links" },
  media: { nl: "Media", en: "Media" },
  dashboard: { nl: "Dashboardtegels", en: "Dashboard tiles" },
  calendar: { nl: "Kalender", en: "Calendar" },
  tickets: { nl: "Tickets", en: "Tickets" },
  forms: { nl: "Formulieren", en: "Forms" },
  shift: { nl: "Shiften", en: "Shifts" },
  theokot: { nl: "Theokot", en: "Theokot" },
  meetings: { nl: "Grocomeet & Bureau", en: "Grocomeet & Bureau" },
  lesbezoeken: { nl: "Lesbezoeken", en: "Classroom visits" },
  palPlus: { nl: "PAL+", en: "PAL+" },
  piano: { nl: "Piano", en: "Piano" },
  mailinglists: { nl: "Mailinglijsten", en: "Mailing lists" },
  alumni: { nl: "Alumni", en: "Alumni" },
  logistiek: { nl: "Uitleendienst", en: "Equipment rental" },
  google: { nl: "Google Workspace", en: "Google Workspace" },
  expenses: { nl: "Rekeningen", en: "Expenses" },
  cashRegisters: { nl: "Kassa's", en: "Cash registers" },
  collectgo: { nl: "Collect&Go", en: "Collect&Go" },
  accounting: { nl: "Boekhoudcodes", en: "Accounting codes" },
  bestuursorgaan: { nl: "Bestuursorgaan", en: "Board meeting" },
  vault: { nl: "Wachtwoordkluis", en: "Password vault" },
  door: { nl: "Deur", en: "Door" },
  fakscanner: { nl: "Fakscanner", en: "Fakscanner" },
  sso: { nl: "SSO", en: "SSO" },
  it: { nl: "IT-configuratie", en: "IT configuration" },
} as const;

export type AuditGroup = keyof typeof AUDIT_GROUPS;

export type AuditEntry = {
  action: AuditAction;
  entity: AuditEntity;
  /** Id van het onderwerp, voor "toon alles over dit ding". Mag ontbreken. */
  entityId?: string | null;
  /**
   * Hoe het onderwerp heette op het moment van de actie ("Career Fair"). Dit is
   * waar de zoekbalk op zoekt, dus zet er de naam in die iemand zou intypen,
   * niet een id.
   */
  target: string;
  /** Wat er precies gebeurde, bv. "titel en datum gewijzigd". Optioneel. */
  summary?: string | null;
};

/**
 * "titel, startdatum en locatie gewijzigd" — welke velden een bewerking effectief
 * raakte. Zonder dit zegt een update-regel enkel *dat* iemand iets bewerkte, wat
 * bij een pagina of een evenement de helft van de vraag is.
 *
 * Vergelijkt enkel de sleutels die in `labels` staan, zodat velden die altijd
 * meeschrijven (`updatedAt`, `createdById`) geen ruis maken.
 */
export function describeChanges(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  labels: Record<string, string>,
): string | null {
  const changed = [
    ...new Set(
      Object.entries(labels)
        // `undefined` in `after` betekent "niet meegeschreven" (zo leest Prisma het
        // ook), niet "leeggemaakt". Zonder deze regel zou een gedeeltelijke update
        // elk veld dat ze niet aanraakt als gewijzigd melden.
        .filter(([key]) => after[key] !== undefined && !sameValue(before[key], after[key]))
        .map(([, label]) => label),
    ),
    // Ontdubbeld, want twee kolommen kunnen samen één ding zijn: `imageFocusX` en
    // `imageFocusY` zijn allebei "uitsnede van de afbeelding", en die twee keer
    // opsommen leest als een fout in het logboek.
  ];

  if (changed.length === 0) return null;
  if (changed.length === 1) return `${changed[0]} gewijzigd`;
  const last = changed[changed.length - 1];
  return `${changed.slice(0, -1).join(", ")} en ${last} gewijzigd`;
}

/** Een lege string en `null` zijn voor een logregel hetzelfde: leeg. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    const time = (v: unknown) => (v instanceof Date ? v.getTime() : v);
    return time(a) === time(b);
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, i) => value === b[i]);
  }
  const empty = (v: unknown) => (v === "" ? null : v);
  return empty(a) === empty(b);
}

/** Knipt een waarde af zodat één regel nooit een halve pagina tekst wordt. */
function trim(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

/**
 * Schrijft één regel in het adminlogboek.
 *
 * Roep dit aan *nadat* de wijziging geslaagd is en vóór een eventuele
 * `redirect()` (die gooit). De actor is altijd de echt ingelogde gebruiker, ook
 * wanneer een superadmin in authorisatievoorbeeld-modus staat: het logboek moet
 * zeggen wie het deed, niet in wiens huid die persoon keek.
 *
 * Faalt nooit naar buiten toe: een kapotte logregel mag een geslaagde actie niet
 * ongedaan maken of de gebruiker een foutmelding tonen.
 */
export async function logAudit(entry: AuditEntry): Promise<void> {
  try {
    const session = await getActualSession();
    await writeAudit(entry, {
      actorId: session?.user.id ?? null,
      actorName: session?.user.name ?? "Systeem",
    });
  } catch (err) {
    console.error("[audit] kon actie niet loggen", err);
    Sentry.captureException(err);
  }
}

/**
 * Schrijft een auditregel voor een benoemde systeemintegratie zonder te doen
 * alsof ze een ingelogd lid is. De naam komt uit serverconfiguratie, nooit uit
 * request-input. Dit is onder meer de actor voor create-only MCP-tools.
 */
export async function logSystemAudit(
  entry: AuditEntry,
  actorName: string,
  actorId?: string | null,
): Promise<void> {
  try {
    await writeAudit(entry, { actorId: actorId ?? null, actorName: actorName || "Systeem" });
  } catch (err) {
    console.error("[audit] kon systeemactie niet loggen", err);
    Sentry.captureException(err);
  }
}

async function writeAudit(
  entry: AuditEntry,
  actor: { actorId: string | null; actorName: string },
): Promise<void> {
  await prisma.adminAuditLog.create({
    data: {
      actorId: actor.actorId,
      actorName: trim(actor.actorName, 200),
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      target: trim(entry.target || "—", 200),
      summary: entry.summary ? trim(entry.summary, 500) : null,
    },
  });

  await maybePrune();
}

/** Verwijdert regels ouder dan de bewaartermijn. Geeft het aantal terug. */
export async function pruneAuditLog(): Promise<number> {
  const cutoff = new Date(Date.now() - AUDIT_RETENTION_DAYS * 86_400_000);
  const { count } = await prisma.adminAuditLog.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  return count;
}

/**
 * Snoeien hoort bij het schrijven, maar niet bij élke schrijfactie: één
 * `deleteMany` per logregel is zonde. Er is bewust geen cron voor; een timer per
 * proces is genoeg voor een tabel die enkel door beheerders gevuld wordt. De
 * logboekpagina snoeit ook zelf, dus zelfs een proces dat net herstart is loopt
 * niet achter.
 */
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
let lastPruneAt = 0;

async function maybePrune(): Promise<void> {
  const now = Date.now();
  if (now - lastPruneAt < PRUNE_INTERVAL_MS) return;
  lastPruneAt = now;
  await pruneAuditLog();
}
