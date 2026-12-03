import "server-only";

import fs from "node:fs";
import path from "node:path";
import { envSaysProduction } from "@vtk/db/productionGuard";
import type { GoogleConfig } from "./config";

/**
 * Een nagebootste Google Workspace voor lokaal werk, aan met `GOOGLE_FAKE=1`.
 *
 * Zonder dit kan je lokaal niets van de koppeling uitproberen: geen accounts
 * aanmaken, geen lijsten synchroniseren, geen kiesploeg die aantreedt. Dat liep
 * dus pas op dev voor het eerst, met echte accounts. Dit vangt elke aanroep op
 * in `authorizedFetch` (`client.ts`) en beantwoordt ze uit een JSON-bestand,
 * zodat alles boven die ene functie de echte code is.
 *
 * - **Nooit op een server**: enkel wanneer de database op deze machine staat
 *   (`localhost`, `127.0.0.1`), of in `next dev`. Zo kan je een productiebuild
 *   in een container lokaal nakijken, maar zet een `GOOGLE_FAKE=1` in de `.env`
 *   van dev of liv niets aan: daar heet de database `postgres`. Wijst
 *   `BETTER_AUTH_URL` naar vtk.be, dan staat het altijd uit.
 * - De toestand staat in `.google-fake.json` naast de app (gitignored), of in
 *   `GOOGLE_FAKE_FILE`. `npm run db:demo:kiesploeg` vult het met accounts.
 *   Verwijder het bestand om met een leeg domein te beginnen.
 * - Nagebootst: accounts (aanmaken, OU, schorsen, aliassen), groepen en hun
 *   leden en instellingen, en de Gmail-instellingen (afzender, doorsturen).
 *   **Een account in een OU uit `gmailOffOrgUnits` krijgt bij elke Gmail-aanroep
 *   dezelfde weigering als bij Google**: zo zie je lokaal wat de sync doet met
 *   een kiesploeglid zonder Gmail. Drive, Chat en het logboek antwoorden met
 *   501.
 */

export function googleFakeEnabled(
  env: { readonly [key: string]: string | undefined } = process.env,
): boolean {
  if (env.GOOGLE_FAKE !== "1" || envSaysProduction(env)) return false;
  return env.NODE_ENV !== "production" || databaseIsLocal(env.DATABASE_URL);
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function databaseIsLocal(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return LOCAL_HOSTS.has(new URL(url.trim().replace(/^["']|["']$/g, "")).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export const FAKE_GOOGLE_CONFIG: GoogleConfig = {
  domain: "vtk.be",
  subject: "it@vtk.be",
  clientEmail: "nagebootst@localhost",
  privateKey: "nagebootst",
  oauth: null,
  fullOrgUnit: "/",
  restrictedOrgUnit: "/Kiesploeg/Ontvangen",
  aliasSenderOrgUnit: "/Kiesploeg/Verzenden",
  driveSubject: null,
};

type FakeUser = {
  id: string;
  primaryEmail: string;
  name: { givenName: string; familyName: string; fullName: string };
  orgUnitPath: string;
  suspended: boolean;
  aliases: string[];
  sendAs: { sendAsEmail: string; isDefault?: boolean; isPrimary?: boolean; verificationStatus?: string }[];
  forwarding: { address: string; verificationStatus: string }[];
  autoForwarding: { enabled: boolean; emailAddress?: string };
};

type FakeGroup = {
  id: string;
  email: string;
  name: string;
  description?: string;
  aliases: string[];
  members: { id: string; email: string; role: "OWNER" | "MANAGER" | "MEMBER"; type: string; status: string }[];
  settings: Record<string, string>;
};

export type FakeStore = {
  users: FakeUser[];
  groups: FakeGroup[];
  /** OU's waar Gmail uit staat, zoals de OU van een kiesploeg. */
  gmailOffOrgUnits: string[];
  /** De laatste aanroepen die iets wijzigden, nieuwste eerst; om na te kijken wat de site deed. */
  log: { at: string; call: string }[];
};

export function fakeStorePath(): string {
  return process.env.GOOGLE_FAKE_FILE || path.join(process.cwd(), ".google-fake.json");
}

export function emptyFakeStore(): FakeStore {
  return { users: [], groups: [], gmailOffOrgUnits: [], log: [] };
}

function load(): FakeStore {
  try {
    return { ...emptyFakeStore(), ...(JSON.parse(fs.readFileSync(fakeStorePath(), "utf8")) as Partial<FakeStore>) };
  } catch {
    return emptyFakeStore();
  }
}

function save(store: FakeStore): void {
  store.log = store.log.slice(0, 200);
  fs.writeFileSync(fakeStorePath(), `${JSON.stringify(store, null, 2)}\n`);
}

/** Een gebruiker zoals de seed hem in het bestand zet. */
export function fakeUser(input: {
  email: string;
  givenName: string;
  familyName: string;
  orgUnitPath?: string;
}): FakeUser {
  const email = input.email.toLowerCase();
  return {
    id: `fake-${email.replace(/[^a-z0-9]/g, "")}`,
    primaryEmail: email,
    name: { givenName: input.givenName, familyName: input.familyName, fullName: `${input.givenName} ${input.familyName}` },
    orgUnitPath: input.orgUnitPath ?? "/",
    suspended: false,
    aliases: [],
    sendAs: [{ sendAsEmail: email, isDefault: true, isPrimary: true, verificationStatus: "accepted" }],
    forwarding: [],
    autoForwarding: { enabled: false },
  };
}

function json(status: number, body: unknown): Response {
  return new Response(status === 204 || body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function error(status: number, message: string): Response {
  return json(status, { error: { code: status, message } });
}

let counter = 0;
function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

const DIRECTORY = "/admin/directory/v1";

/** Beantwoordt één aanroep naar Google uit het bestand. */
export async function fakeGoogleFetch(method: string, rawUrl: string, body: unknown): Promise<Response> {
  const url = new URL(rawUrl);
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const store = load();
  const input = (body ?? {}) as Record<string, unknown>;
  const write = (call: string, response: Response) => {
    store.log.unshift({ at: new Date().toISOString(), call });
    save(store);
    return response;
  };

  const findUser = (key: string) => {
    const k = key.toLowerCase();
    return store.users.find((u) => u.id === key || u.primaryEmail === k || u.aliases.includes(k));
  };
  const findGroup = (key: string) => {
    const k = key.toLowerCase();
    return store.groups.find((g) => g.id === key || g.email === k || g.aliases.includes(k));
  };
  const addressTaken = (address: string) => Boolean(findUser(address) || findGroup(address));

  // --- Directory ------------------------------------------------------------
  if (url.hostname === "admin.googleapis.com" && url.pathname.startsWith(DIRECTORY)) {
    const [, , , resource, key, sub, subKey] = parts;

    if (resource === "users") {
      if (!key) {
        if (method === "GET") return json(200, { users: store.users });
        if (method === "POST") {
          const email = String(input.primaryEmail ?? "").toLowerCase();
          if (addressTaken(email)) return error(409, "Entity already exists.");
          const name = (input.name ?? {}) as { givenName?: string; familyName?: string };
          const user = fakeUser({
            email,
            givenName: name.givenName ?? "",
            familyName: name.familyName ?? "",
            orgUnitPath: (input.orgUnitPath as string | undefined) ?? "/",
          });
          store.users.push(user);
          return write(`account ${email} aangemaakt in ${user.orgUnitPath}`, json(200, user));
        }
      }
      const user = key ? findUser(key) : undefined;
      if (!user) return error(404, "Resource Not Found: userKey");
      if (!sub) {
        if (method === "GET") return json(200, user);
        if (method === "PUT" || method === "PATCH") {
          const changes: string[] = [];
          if (typeof input.orgUnitPath === "string" && input.orgUnitPath !== user.orgUnitPath) {
            changes.push(`naar ${input.orgUnitPath}`);
            user.orgUnitPath = input.orgUnitPath;
          }
          if (typeof input.suspended === "boolean" && input.suspended !== user.suspended) {
            changes.push(input.suspended ? "geschorst" : "terug open");
            user.suspended = input.suspended;
          }
          return write(`${user.primaryEmail}: ${changes.join(", ") || "niets veranderd"}`, json(200, user));
        }
      }
      if (sub === "aliases") {
        if (method === "POST") {
          const alias = String(input.alias ?? "").toLowerCase();
          if (user.aliases.includes(alias)) return error(409, "Entity already exists.");
          if (addressTaken(alias)) return error(409, "Entity already exists.");
          user.aliases.push(alias);
          return write(`alias ${alias} op ${user.primaryEmail}`, json(200, { alias }));
        }
        if (method === "DELETE" && subKey) {
          if (!user.aliases.includes(subKey.toLowerCase())) return error(404, "Resource Not Found: alias");
          user.aliases = user.aliases.filter((a) => a !== subKey.toLowerCase());
          return write(`alias ${subKey} weg van ${user.primaryEmail}`, json(204, undefined));
        }
      }
    }

    if (resource === "groups") {
      if (!key) {
        if (method === "GET") {
          return json(200, {
            groups: store.groups.map((g) => ({
              id: g.id,
              email: g.email,
              name: g.name,
              description: g.description,
              aliases: g.aliases,
              directMembersCount: String(g.members.length),
            })),
          });
        }
        if (method === "POST") {
          const email = String(input.email ?? "").toLowerCase();
          if (addressTaken(email)) return error(409, "Entity already exists.");
          const group: FakeGroup = {
            id: newId("group"),
            email,
            name: String(input.name ?? email),
            description: input.description as string | undefined,
            aliases: [],
            members: [],
            settings: {},
          };
          store.groups.push(group);
          return write(`groep ${email} aangemaakt`, json(200, { ...group, members: undefined }));
        }
      }
      const group = key ? findGroup(key) : undefined;
      if (!group) return error(404, "Resource Not Found: groupKey");
      if (!sub) {
        if (method === "GET") return json(200, { ...group, members: undefined, directMembersCount: String(group.members.length) });
        if (method === "PUT" || method === "PATCH") {
          if (typeof input.name === "string") group.name = input.name;
          if (typeof input.description === "string") group.description = input.description;
          if (typeof input.email === "string") group.email = input.email.toLowerCase();
          return write(`groep ${group.email} bijgewerkt`, json(200, group));
        }
        if (method === "DELETE") {
          store.groups = store.groups.filter((g) => g !== group);
          return write(`groep ${group.email} verwijderd`, json(204, undefined));
        }
      }
      if (sub === "aliases") {
        if (method === "POST") {
          const alias = String(input.alias ?? "").toLowerCase();
          if (addressTaken(alias)) return error(409, "Entity already exists.");
          group.aliases.push(alias);
          return write(`alias ${alias} op groep ${group.email}`, json(200, { alias }));
        }
        if (method === "DELETE" && subKey) {
          group.aliases = group.aliases.filter((a) => a !== subKey.toLowerCase());
          return write(`alias ${subKey} weg van groep ${group.email}`, json(204, undefined));
        }
      }
      if (sub === "members") {
        if (method === "GET" && !subKey) return json(200, { members: group.members });
        if (method === "POST") {
          const email = String(input.email ?? "").toLowerCase();
          if (group.members.some((m) => m.email === email)) return error(409, "Member already exists.");
          const internal = email.endsWith("@vtk.be");
          group.members.push({
            id: newId("member"),
            email,
            role: (input.role as "MEMBER" | undefined) ?? "MEMBER",
            type: findGroup(email) ? "GROUP" : internal ? "USER" : "EXTERNAL",
            status: "ACTIVE",
          });
          return write(`${email} in ${group.email}`, json(200, group.members.at(-1)));
        }
        if (method === "DELETE" && subKey) {
          const before = group.members.length;
          group.members = group.members.filter((m) => m.email !== subKey.toLowerCase() && m.id !== subKey);
          if (group.members.length === before) return error(404, "Resource Not Found: memberKey");
          return write(`${subKey} uit ${group.email}`, json(204, undefined));
        }
      }
    }
    return error(501, `Niet nagebootst in GOOGLE_FAKE: ${method} ${url.pathname}`);
  }

  // --- Groups Settings ------------------------------------------------------
  if (url.hostname === "www.googleapis.com" && url.pathname.startsWith("/groups/v1/groups/")) {
    const group = findGroup(parts[3] ?? "");
    if (!group) return error(404, "Resource Not Found");
    if (method === "GET") return json(200, group.settings);
    if (method === "PATCH" || method === "PUT") {
      Object.assign(group.settings, input as Record<string, string>);
      return write(`instellingen van ${group.email}`, json(200, group.settings));
    }
  }

  // --- Gmail-instellingen van één lid ----------------------------------------
  if (url.hostname === "gmail.googleapis.com") {
    // /gmail/v1/users/{email}/settings/{kind}/{key}
    const [, , , mailbox, settings, kind, key] = parts;
    const user = mailbox ? findUser(mailbox) : undefined;
    if (!user || settings !== "settings") return error(404, "Not Found");
    if (user.suspended) return error(400, "Delegation denied: the user is suspended");
    if (store.gmailOffOrgUnits.some((ou) => user.orgUnitPath === ou || user.orgUnitPath.startsWith(`${ou}/`))) {
      // Wat Google antwoordt voor een account waarvoor Gmail uit staat.
      return error(400, "Mail service not enabled");
    }
    if (kind === "sendAs") {
      if (method === "GET" && !key) return json(200, { sendAs: user.sendAs });
      if (method === "POST") {
        const sendAsEmail = String(input.sendAsEmail ?? "").toLowerCase();
        if (input.isDefault) for (const s of user.sendAs) s.isDefault = false;
        user.sendAs.push({ sendAsEmail, isDefault: Boolean(input.isDefault), verificationStatus: "accepted" });
        return write(`${user.primaryEmail}: afzender ${sendAsEmail}`, json(200, user.sendAs.at(-1)));
      }
      const entry = user.sendAs.find((s) => s.sendAsEmail === key?.toLowerCase());
      if (!entry) return error(404, "Not Found");
      if (method === "PATCH") {
        if (input.isDefault) for (const s of user.sendAs) s.isDefault = s === entry;
        return write(`${user.primaryEmail}: standaardafzender ${entry.sendAsEmail}`, json(200, entry));
      }
      if (method === "DELETE") {
        user.sendAs = user.sendAs.filter((s) => s !== entry);
        return write(`${user.primaryEmail}: afzender ${entry.sendAsEmail} weg`, json(204, undefined));
      }
    }
    if (kind === "forwardingAddresses" && method === "POST") {
      const address = String(input.forwardingEmail ?? "").toLowerCase();
      // Zoals bij Google: een extern adres wacht op de bevestigingsmail.
      const verificationStatus = address.endsWith("@vtk.be") ? "accepted" : "pending";
      user.forwarding.push({ address, verificationStatus });
      return write(
        `${user.primaryEmail}: doorsturen naar ${address} (${verificationStatus})`,
        json(200, { forwardingEmail: address, verificationStatus }),
      );
    }
    if (kind === "autoForwarding" && method === "PUT") {
      user.autoForwarding = { enabled: Boolean(input.enabled), emailAddress: input.emailAddress as string | undefined };
      return write(`${user.primaryEmail}: doorsturen ${input.enabled ? "aan" : "uit"}`, json(200, user.autoForwarding));
    }
  }

  return error(501, `Niet nagebootst in GOOGLE_FAKE: ${method} ${url.hostname}${url.pathname}`);
}
