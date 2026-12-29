import "server-only";

import { PERMISSIONS, isPermission, type Permission } from "@vtk/auth";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { prisma } from "@vtk/db";

export type McpAuthKind = "static" | "oauth";

export type McpPrincipal = {
  authKind: McpAuthKind;
  userId: string | null;
  userName: string | null;
  clientName: string;
  scopes: ReadonlySet<string>;
  permissions: ReadonlySet<Permission>;
  allPermissions: boolean;
  groupCodes: ReadonlySet<string>;
  allGroups: boolean;
  roleCodes: ReadonlySet<string>;
};

export type McpPermissionPolicy = {
  reads: readonly string[];
  creates: readonly string[];
  blocked: readonly string[];
};

/**
 * Expliciete MCP-dekking voor elke canonieke applicatiepermissie. Door
 * `satisfies Record<Permission, ...>` breekt typecheck zodra iemand een nieuwe
 * websitepermissie toevoegt zonder bewust te beslissen wat MCP ermee mag.
 */
export const MCP_PERMISSION_POLICY = {
  "pages.edit": { reads: ["pages"], creates: ["app_create:page"], blocked: ["update page content"] },
  "pages.editAll": { reads: ["pages"], creates: ["app_create:page"], blocked: ["update page content"] },
  "pages.manage": { reads: ["pages", "navigation"], creates: ["app_create:page"], blocked: ["reorder or move pages"] },
  "pages.publish": { reads: ["pages"], creates: [], blocked: ["publish or unpublish pages"] },
  "pages.delete": { reads: ["pages"], creates: [], blocked: ["delete pages"] },
  "header.manage": { reads: ["navigation"], creates: ["app_create:header_tab", "app_create:header_link"], blocked: ["update, reorder or delete navigation"] },
  "calendar.create": { reads: ["calendar"], creates: ["app_create:calendar_event", "calendar_create_event"], blocked: ["update or delete events"] },
  "calendar.manageAll": { reads: ["calendar"], creates: ["app_create:calendar_event", "app_create:calendar_category", "calendar_create_event", "calendar_create_category"], blocked: ["update, publish or delete events"] },
  "tickets.create": { reads: ["tickets"], creates: ["app_create:ticket_event", "app_create:ticket_type", "app_create:ticket_question", "app_create:ticket_gate"], blocked: ["publish, sell, scan or refund tickets"] },
  "tickets.manageAll": { reads: ["tickets", "ticket_orders"], creates: ["app_create:ticket_event", "app_create:ticket_type", "app_create:ticket_question", "app_create:ticket_gate"], blocked: ["publish, sell, scan, resend or refund tickets"] },
  // Een sjabloon stuurt elk ticketevent dat erna gemaakt wordt; dat is geen
  // create-kind maar een regel, en die schrijft een agent niet.
  "tickets.templates": { reads: [], creates: [], blocked: ["create or edit ticket templates"] },
  "forms.create": { reads: ["forms"], creates: ["app_create:form", "app_create:form_section", "app_create:form_field"], blocked: ["publish forms or submit entries"] },
  "forms.manageAll": { reads: ["forms", "form_entries"], creates: ["app_create:form", "app_create:form_section", "app_create:form_field"], blocked: ["publish forms, submit entries or send mail"] },
  "photos.upload": { reads: ["photos"], creates: ["app_create:photo_album"], blocked: ["upload assets or publish albums"] },
  "photos.createAlbums": { reads: ["photos"], creates: ["app_create:photo_album"], blocked: ["upload assets, publish or delete albums"] },
  "photos.manageAlbums": { reads: ["photos"], creates: ["app_create:photo_album"], blocked: ["modify, publish or delete albums", "create, change or revoke private album links"] },
  "users.search": { reads: ["user_search"], creates: [], blocked: ["create or modify accounts"] },
  "users.view": { reads: ["users"], creates: [], blocked: ["create or modify accounts"] },
  "users.edit": { reads: ["users"], creates: [], blocked: ["create, modify or deactivate accounts"] },
  "users.bulkImport": { reads: ["users"], creates: [], blocked: ["bulk-import accounts"] },
  "groups.manage": { reads: ["groups"], creates: ["app_create:group(PRAESIDIUM)"], blocked: ["modify memberships or grants"] },
  "werkgroepen.manage": { reads: ["groups"], creates: ["app_create:group(WERKGROEP)"], blocked: ["modify memberships or grants"] },
  "werkgroepen.manageOwnMembers": { reads: [], creates: [], blocked: ["modify memberships"] },
  "werkgroepen.editOwnInfo": { reads: [], creates: [], blocked: ["edit werkgroep info text"] },
  "jaarwerkingen.manage": { reads: ["groups"], creates: ["app_create:group(JAARWERKING)"], blocked: ["modify memberships or grants"] },
  "jaarwerkingen.manageOwnMembers": { reads: [], creates: [], blocked: ["modify memberships"] },
  "roles.manage": { reads: ["roles"], creates: ["app_create:role"], blocked: ["assign roles or permissions"] },
  // De taakverdeling koppelt namen van postleden aan wat ze doen. Een agent
  // heeft daar niets te zoeken, en iemand een taak geven is geen create.
  "tasks.view": { reads: [], creates: [], blocked: ["read who does what within the posts"] },
  "tasks.manageOwn": { reads: [], creates: [], blocked: ["create, assign or delete post tasks"] },
  "tasks.manage": { reads: [], creates: [], blocked: ["create, assign or delete post tasks"] },
  "mailinglists.export": { reads: ["mailing_lists"], creates: [], blocked: ["send mail or change subscriptions"] },
  // Het alumni-adresboek is een lijst met naam, e-mail en afstudeerjaar van
  // mensen die geen account hebben en dus nooit zelf iets aanvinkten. Niets
  // ervan gaat door dit endpoint, ook niet lezend.
  "alumni.manage": { reads: [], creates: [], blocked: ["read or edit the alumni address book"] },
  // Persoonsgegevens plus betaalstatus: niets ervan gaat naar een agent, en
  // lid maken is een geldbeslissing.
  "leden.manage": { reads: [], creates: [], blocked: ["read the member list or grant memberships"] },
  "pocs.manage": { reads: ["pocs"], creates: ["app_create:poc"], blocked: ["add representatives, update or delete POCs"] },
  "discord.manage": { reads: [], creates: [], blocked: ["link or unlink Discord accounts, ban or lift bans"] },
  "partners.manage": { reads: ["partners"], creates: ["app_create:partner"], blocked: ["upload logos, update or delete partners"] },
  "home.edit": { reads: ["editorial_settings"], creates: [], blocked: ["overwrite homepage settings"] },
  "announcements.manage": { reads: ["announcements"], creates: ["app_create:announcement"], blocked: ["activate announcements"] },
  "news.manage": { reads: [], creates: [], blocked: ["create, publish or hide homepage news"] },
  // Een pushbericht gaat rechtstreeks naar de telefoons van de leden en is niet
  // terug te nemen. Dat is geen `create` maar een operationeel neveneffect, dus
  // MCP mag het onder geen enkele voorwaarde.
  "app.push": { reads: [], creates: [], blocked: ["send push notifications"] },
  "openingHours.manageOwn": { reads: ["editorial_settings"], creates: [], blocked: ["overwrite opening hours"] },
  "media.manage": { reads: ["editorial_settings", "photos"], creates: ["app_create:photo_album"], blocked: ["upload or overwrite media settings", "create, change or revoke private album links"] },
  "dashboard.manage": { reads: ["dashboard"], creates: ["app_create:dashboard_tile"], blocked: ["update or delete dashboard tiles"] },
  "dashboard.manageOwn": { reads: ["dashboard"], creates: ["app_create:dashboard_tile(GROUP)"], blocked: ["update or delete dashboard tiles"] },
  "shortlinks.manage": { reads: ["shortlinks"], creates: ["app_create:short_link"], blocked: ["enable, update or delete short links"] },
  "shift.edit": { reads: ["shifts"], creates: ["app_create:shift"], blocked: ["update shifts or enrol participants"] },
  "shift.editAll": { reads: ["shifts"], creates: ["app_create:shift"], blocked: ["update shifts or enrol participants"] },
  "shift.reward": { reads: ["shifts"], creates: [], blocked: ["pay shift rewards"] },
  // Bonnetjes afboeken is geld afboeken en is niet terug te draaien; dat is een
  // operationeel neveneffect en geen `create`. MCP mag het onder geen beding.
  // Ook geen leesrecht op `shifts`: dit recht gaat over één betaling aanvaarden
  // aan een toog, niet over de shiftadministratie van de hele kring inkijken.
  "shift.rewardRedeem": { reads: [], creates: [], blocked: ["redeem shift vouchers as payment"] },
  "shift.ranking": { reads: ["shift_ranking"], creates: [], blocked: [] },
  // Een sjabloon is de reeks die iemand anders daarna in één klik neerzet, en
  // `theokot` bemant automatisch elke verkoopdag. Een agent die er een shift bij
  // zet, zet die stil op elke toekomstige editie.
  "shift.templates": { reads: [], creates: [], blocked: ["create or edit shift templates"] },
  "shift.manual": { reads: [], creates: [], blocked: ["manually grant or revoke extra shifts"] },
  // Telefoonnummers en een oordeel over wie in het praesidium te weinig doet:
  // niets ervan gaat naar een agent, ook niet lezend.
  "shift.praesidium": { reads: [], creates: [], blocked: ["read or change the praesidium shift overview"] },
  "theokot.manage": { reads: ["theokot"], creates: ["app_create:theokot_product", "app_create:theokot_session"], blocked: ["open sessions, ban users or alter orders"] },
  "theokot.pickup": { reads: ["theokot"], creates: [], blocked: ["mark orders picked up or redeem vouchers"] },
  // Een verhuuraanvraag is één student met zijn naam, telefoonnummer en adres,
  // plus wat hij van plan is. Daar gaat niets van door dit endpoint, ook niet
  // lezend; aanmaken zou bovendien een mail naar de behandelaars sturen.
  "theokot.rentals.view": { reads: [], creates: [], blocked: ["read rental requests"] },
  "theokot.rentals.manage": { reads: [], creates: [], blocked: ["read, decide on or answer rental requests"] },
  "grocomeet.reserve": { reads: ["meeting_schedule"], creates: [], blocked: ["reserve products or incur a payment"] },
  "grocomeet.manage": { reads: ["meetings"], creates: ["app_create:meeting(GROCOMEET)"], blocked: ["reserve products, mark payments or alter stock"] },
  "bureau.manage": { reads: ["meetings"], creates: ["app_create:meeting(BUREAU)"], blocked: ["reserve products or alter stock"] },
  "lesbezoeken.view": { reads: ["lesbezoek_calendar"], creates: [], blocked: [] },
  "lesbezoeken.manage": { reads: ["lesbezoeken"], creates: ["app_create:lesbezoek_organisation", "app_create:lesbezoek", "app_create:lesbezoek_peculiarity"], blocked: ["approve, reject or send email"] },
  // Wie hulp vraagt bij welk vak, en wie er naar een sessie kwam, ziet enkel
  // Onderwijs; de bonnetjes van de tutors zijn geld. Een agent leest hier dus
  // niets en maakt niets aan, ook geen vak: de lijst is klein en Onderwijs
  // houdt ze zelf bij.
  "pal.manage": { reads: [], creates: [], blocked: ["read or decide PAL+ requests, plan sessions, mark attendance or change tutor rewards"] },
  "piano.manage": { reads: ["piano"], creates: ["app_create:piano_window"], blocked: ["create closures, reserve or cancel slots"] },
  "urenloop.manage": { reads: [], creates: [], blocked: ["change 24-hour run dates or overwrite live race stats"] },
  "logistiek.manage": { reads: ["logistiek"], creates: ["app_create:uitleen_category", "app_create:uitleen_item", "app_create:uitleen_event"], blocked: ["reserve stock, approve requests, move money or plan transport"] },
  "logistiek.helpers": { reads: [], creates: [], blocked: ["add or remove trip passengers"] },
  "logistiek.theokot": { reads: [], creates: [], blocked: ["change Theokot inventory or decide on Theokot equipment requests"] },
  "door.open": { reads: [], creates: [], blocked: ["open doors"] },
  "door.remoteOpen": { reads: [], creates: [], blocked: ["open doors remotely"] },
  "door.manage": { reads: ["door"], creates: [], blocked: ["grant access, create shortcut tokens or open doors"] },
  "fakscanner.manage": { reads: ["fakscanner"], creates: [], blocked: ["record scans, award drinks or overwrite configuration"] },
  // Het beheer van de fakbar-site draait op haar eigen app (apps/fakbar), niet op
  // dit endpoint; de tellingen, drankkaart en uren staan in geen MCP-catalogus.
  "fakbar.manage": { reads: [], creates: [], blocked: ["read or change fakbar counts, menu, hours, rentals or photos"] },
  "modules.logistiek.access": { reads: ["logistiek_catalog"], creates: [], blocked: ["change module access"] },
  "modules.cursusdienst.access": { reads: ["module_access"], creates: [], blocked: ["change module access"] },
  "oauth.client.edit": { reads: ["oauth_clients"], creates: ["app_create:oauth_client"], blocked: ["enable clients, reveal or rotate secrets, grant access or revoke tokens"] },
  // Toegangspoort voor AI-assistenten via OAuth 2.1 op /api/mcp; verleent zelf
  // geen extra data- of create-rechten.
  "mcp.use": { reads: [], creates: [], blocked: [] },
  // Groepsadressen bevatten de mailadressen van elk lid van een post, en de sync
  // schrijft rechtstreeks in Google. Niets van dit alles gaat via MCP.
  "mailgroups.manage": { reads: [], creates: [], blocked: ["read or change group addresses, their members or the Google Workspace link"] },
  "googleAccounts.manage": { reads: [], creates: [], blocked: ["create Google accounts, move users between org units or change mailbox settings"] },
  "kiesploeg.manage": { reads: [], creates: [], blocked: ["read or change the kiesploeg, its posts, members or addresses"] },
  "vault.editOwn": { reads: ["vault_metadata"], creates: [], blocked: ["read or write passwords"] },
  "vault.manage": { reads: ["vault_metadata"], creates: [], blocked: ["read or write passwords, link posts or synchronize Vaultwarden"] },
  // Rekeningen dragen namen, rekeningnummers en foto's van bonnetjes, en aan de
  // andere kant een terugbetaling. Niets ervan gaat door dit endpoint, ook niet
  // lezend, en er is geen create-kind: een rekening zonder bonnetje bestaat niet.
  "expenses.submit": { reads: [], creates: [], blocked: ["submit expenses or upload receipts"] },
  // De handtekeninggenerator is een accountfunctie op de website zelf: geen
  // catalogusresource, geen create-kind.
  "signature.generate": { reads: [], creates: [], blocked: ["generate an email signature"] },
  "expenses.managePost": { reads: [], creates: [], blocked: ["read or edit expenses"] },
  "expenses.reimbursePost": { reads: [], creates: [], blocked: ["read expenses or mark reimbursements"] },
  "expenses.manage": { reads: [], creates: [], blocked: ["read or edit expenses, mark reimbursements or forward to the accountant"] },
  // Een kassa is geld dat iemand fysiek meekrijgt en terugbrengt; aanvaarden
  // stuurt een mail en de telling is de basis van het kasboek. Niets ervan gaat
  // door dit endpoint, ook niet lezend.
  "cashRegisters.request": { reads: [], creates: [], blocked: ["request a cash register"] },
  "cashRegisters.manage": { reads: [], creates: [], blocked: ["read, accept, count or delete cash registers"] },
  "collectgo.manage": { reads: [], creates: [], blocked: ["read receipts, link orders or log in to Xtra"] },
  // De budgetten en resultaten van elke post zijn voor Groep 5, en het IT-recht
  // admin draagt dit bewust niet; een agent leest ze dus ook niet.
  "bestuursorgaan.manage": { reads: [], creates: [], blocked: ["read budgets and results, scan the board folder or link posts"] },
  // Wie er op een BO was, is persoonsgegeven over het praesidium; een agent leest het niet.
  "bestuursorgaan.attendance": { reads: [], creates: [], blocked: ["read attendance at the board meeting"] },
  // De codelijst stuurt wat er in de betaalinfo van elke verkoop staat; een
  // agent hoort die niet aan te passen, en er is geen create-kind.
  "accounting.manage": { reads: [], creates: [], blocked: ["create, edit or delete accounting codes"] },
  "income.manage": { reads: [], creates: [], blocked: ["read, import or match online income"] },
  "audit.view": { reads: ["audit_log"], creates: [], blocked: [] },
  "urenloopApp.manage": { reads: ["urenloop_app"], creates: [], blocked: ["grant download access, issue codes or revoke devices"] },
  "app.release": { reads: [], creates: [], blocked: ["start app builds or submit them to Apple and Google"] },
} as const satisfies Record<Permission, McpPermissionPolicy>;

export function parseConfiguredPermissions(raw: string | undefined): {
  allPermissions: boolean;
  permissions: Permission[];
} | null {
  const values = (raw ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  if (values.length === 1 && values[0] === "*") {
    return { allPermissions: true, permissions: PERMISSIONS.map(({ code }) => code) };
  }
  if (values.some((value) => !isPermission(value))) return null;
  return { allPermissions: false, permissions: [...new Set(values)] as Permission[] };
}

function configuredCodes(raw: string | undefined): { all: boolean; values: string[] } {
  const values = (raw ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  return values.length === 1 && values[0] === "*"
    ? { all: true, values: [] }
    : { all: false, values: [...new Set(values)] };
}

export async function principalAuthExtra(): Promise<Record<string, unknown> | null> {
  const configured = parseConfiguredPermissions(process.env.MCP_PERMISSIONS);
  if (!configured) return null;
  const groups = configuredCodes(process.env.MCP_GROUP_CODES);
  const configuredRoles = configuredCodes(process.env.MCP_ROLE_CODES);
  if (!configured.allPermissions && configured.permissions.length === 0 && !configuredRoles.all && configuredRoles.values.length === 0) {
    return null;
  }

  const roles = configuredRoles.all || configuredRoles.values.length > 0
    ? await prisma.role.findMany({
        where: configuredRoles.all ? undefined : { code: { in: configuredRoles.values } },
        select: {
          code: true,
          permissions: { select: { permission: { select: { code: true } } } },
        },
      })
    : [];
  if (!configuredRoles.all) {
    const found = new Set(roles.map(({ code }) => code));
    if (configuredRoles.values.some((code) => !found.has(code))) return null;
  }
  const rolePermissions = roles.flatMap((role) => role.permissions.map(({ permission }) => permission.code));
  if (rolePermissions.some((permission) => !isPermission(permission))) return null;
  const permissions = configured.allPermissions
    ? configured.permissions
    : [...new Set([...configured.permissions, ...rolePermissions])] as Permission[];
  return {
    permissions,
    allPermissions: configured.allPermissions,
    groupCodes: groups.values,
    allGroups: groups.all,
    roleCodes: roles.map(({ code }) => code),
  };
}

export function principalFromAuthInfo(authInfo: AuthInfo | undefined): McpPrincipal {
  const extra = authInfo?.extra ?? {};
  const authKind: McpAuthKind = extra.authKind === "oauth" ? "oauth" : "static";
  const permissions = Array.isArray(extra.permissions)
    ? extra.permissions.filter((value): value is Permission => typeof value === "string" && isPermission(value))
    : [];
  const strings = (value: unknown) => Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
  return {
    authKind,
    userId: typeof extra.userId === "string" ? extra.userId : null,
    userName: typeof extra.userName === "string" ? extra.userName : null,
    clientName: authInfo?.clientId || "vtk-mcp-agent",
    scopes: new Set(authInfo?.scopes ?? []),
    permissions: new Set(permissions),
    allPermissions: extra.allPermissions === true,
    groupCodes: new Set(strings(extra.groupCodes)),
    allGroups: extra.allGroups === true,
    roleCodes: new Set(strings(extra.roleCodes)),
  };
}

export function hasMcpScope(principal: McpPrincipal, scope: "mcp:read" | "mcp:create"): boolean {
  return principal.scopes.has(scope);
}

export function hasMcpPermission(principal: McpPrincipal, permission: Permission): boolean {
  return principal.allPermissions || principal.permissions.has(permission);
}

export function hasAnyMcpPermission(principal: McpPrincipal, permissions: readonly Permission[]): boolean {
  return permissions.some((permission) => hasMcpPermission(principal, permission));
}

export function canUseMcpGroup(principal: McpPrincipal, groupCode: string): boolean {
  return principal.allGroups || principal.groupCodes.has(groupCode);
}

export function listMcpCapabilities(principal: McpPrincipal) {
  return {
    principal: {
      authKind: principal.authKind,
      userId: principal.userId,
      clientName: principal.clientName,
      scopes: [...principal.scopes].sort(),
      allPermissions: principal.allPermissions,
      permissions: [...principal.permissions].sort(),
      allGroups: principal.allGroups,
      groupCodes: [...principal.groupCodes].sort(),
      roleCodes: [...principal.roleCodes].sort(),
    },
    permissions: PERMISSIONS.map((definition) => ({
      ...definition,
      granted: hasMcpPermission(principal, definition.code),
      policy: MCP_PERMISSION_POLICY[definition.code],
    })),
    invariant: "MCP exposes reads and explicit create-only tools; update, upsert, publish, delete and operational side effects are unavailable.",
  };
}
