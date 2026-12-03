/**
 * Zet een kiesploeg klaar om lokaal de hele weg te lopen: leden in bulk
 * toevoegen, accounts aanmaken zonder Gmail, de standaardlijsten met hun
 * categorie, de CSV voor de recipient address map, en de synchronisatie naar
 * een nagebootste Google Workspace (`apps/web/lib/google/fake.ts`).
 *
 * Draaien:
 *
 *   npm run db:demo:kiesploeg              # zet alles (opnieuw) klaar
 *   npm run db:demo:kiesploeg -- --reset   # enkel opruimen
 *
 * Daarna `GOOGLE_FAKE=1` in `.env` en de devserver (her)starten; aanmelden
 * met je lokale beheerder (`npm run db:admin`). Wat de site "in Google" deed,
 * staat in `apps/web/.google-fake.json` (veld `log`, nieuwste eerst).
 *
 * Wat er klaarstaat, en wat je ermee kan nakijken:
 *
 * - **Kiesploeg Epsilon** (code `epsilon`, treedt aan op 15 juli volgend jaar)
 *   met de OU `/Kiesploeg Epsilon`, waar Gmail in de nagebootste Workspace uit
 *   staat: een Gmail-aanroep voor een account daarin krijgt dezelfde weigering
 *   als bij Google.
 * - Twee **praesidiumleden** met een volwaardig account (Groep 5 en IT dit
 *   werkingsjaar): die krijgen geen tweede account en komen met hun eigen
 *   adres in epsilon@vtk.be.
 * - Twee leden met een account **zonder Gmail**: één met een privéadres (staat
 *   in de CSV), één zonder (staat als waarschuwing op het scherm).
 * - Drie leden **zonder account**: één met privéadres, één zonder, en één
 *   zonder achternaam (die kan geen account krijgen). En Jan Peeters: zijn
 *   adres is al van een oud-lid, dus het voorstel wordt jan.peeters2@vtk.be.
 * - Een oude lijst `epsilon.g5@vtk.be` **zonder categorie**: "Standaardlijsten
 *   aanmaken" zet ze bij Kiesploegen › Epsilon, naast de nieuwe.
 * - Nog 84 leden met een gemengde stand (`bulkPeople`), zodat de ploeg 92
 *   mensen telt, zoals tegen de verkiezingen.
 * - Tien leden van de site die nog **niet in de ploeg** zitten, om toe te
 *   voegen met de zoekbalk of met de lijst die dit script op het einde toont.
 *   Twee van hen heten Lotte Maes: een twijfelgeval.
 *
 * Wat dit script aanmaakt, herkent het aan het domein `@kiesploeg.demo`, het id
 * `demo-kiesploeg...` en de adressen `epsilon@vtk.be` en `epsilon.*@vtk.be`.
 * Weigert te draaien tegen iets anders dan een lokale database.
 */

import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { currentWorkingYear } from "../apps/web/lib/workingYear";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const DOMAIN = "@kiesploeg.demo";
const PREFIX = "demo-kiesploeg";
const OU = "/Kiesploeg Epsilon";
const FAKE_FILE = process.env.GOOGLE_FAKE_FILE || path.join(__dirname, "..", "apps", "web", ".google-fake.json");

function assertLocalDatabase(): void {
  const raw = process.env.DATABASE_URL;
  if (!raw) {
    console.error("DATABASE_URL ontbreekt. Staat je .env op zijn plaats?");
    process.exit(1);
  }
  const host = new URL(raw).hostname;
  if (!LOCAL_HOSTS.has(host)) {
    console.error(`Weigert te draaien: DATABASE_URL wijst naar "${host}" en niet naar een lokale database.`);
    process.exit(1);
  }
}

type DemoPerson = {
  key: string;
  first: string;
  last: string | null;
  rNumber: string;
  /** Een @vtk.be-account, met de OU waar het in de nagebootste Workspace staat. */
  account?: { email: string; ou: string; state: "FULL" | "NO_GMAIL" };
  /** Post van dit werkingsjaar in het praesidium (groepcode). */
  praesidium?: string;
  kiesploeg?: { post: string | null; forwardTo: string | null; function?: "PRAESES" | "VICE" | "SECRETARIS" | "BEHEER" };
};

const PEOPLE: DemoPerson[] = [
  {
    key: "a",
    first: "Ruben",
    last: "Claes",
    rNumber: "r0900001",
    account: { email: "ruben.claes@vtk.be", ou: "/Praesidium", state: "FULL" },
    praesidium: "GROEP5",
    kiesploeg: { post: "g5", forwardTo: null, function: "PRAESES" },
  },
  {
    key: "b",
    first: "Fien",
    last: "Wouters",
    rNumber: "r0900002",
    account: { email: "fien.wouters@vtk.be", ou: "/Praesidium", state: "FULL" },
    praesidium: "IT",
    kiesploeg: { post: "g5", forwardTo: null, function: "BEHEER" },
  },
  {
    key: "c",
    first: "Arne",
    last: "De Smet",
    rNumber: "r0900003",
    account: { email: "arne.desmet@vtk.be", ou: OU, state: "NO_GMAIL" },
    kiesploeg: { post: "marketing", forwardTo: "arne.desmet@gmail.demo" },
  },
  {
    key: "d",
    first: "Noor",
    last: "Vermeulen",
    rNumber: "r0900004",
    account: { email: "noor.vermeulen@vtk.be", ou: OU, state: "NO_GMAIL" },
    kiesploeg: { post: "activiteiten", forwardTo: null },
  },
  { key: "e", first: "Elise", last: "Goossens", rNumber: "r0900005", kiesploeg: { post: null, forwardTo: "elise.goossens@hotmail.demo" } },
  { key: "f", first: "Wout", last: "Jacobs", rNumber: "r0900006", kiesploeg: { post: "marketing", forwardTo: null } },
  { key: "g", first: "Senne", last: null, rNumber: "r0900007", kiesploeg: { post: null, forwardTo: "senne@gmail.demo" } },
  { key: "h", first: "Jan", last: "Peeters", rNumber: "r0900008", kiesploeg: { post: "activiteiten", forwardTo: "jan.p@gmail.demo" } },
  // Nog niet in de ploeg: om toe te voegen.
  { key: "i", first: "Lotte", last: "Maes", rNumber: "r0900011" },
  { key: "j", first: "Lotte", last: "Maes", rNumber: "r0900012" },
  { key: "k", first: "Bram", last: "Willems", rNumber: "r0900013" },
  { key: "l", first: "Hanne", last: "Mertens", rNumber: "r0900014" },
  { key: "m", first: "Kobe", last: "Lambrechts", rNumber: "r0900015" },
  { key: "n", first: "Jana", last: "Dubois", rNumber: "r0900016" },
  { key: "o", first: "Thibault", last: "Van den Broeck", rNumber: "r0900017" },
  { key: "p", first: "Zoë", last: "Hermans", rNumber: "r0900018" },
  { key: "q", first: "Lukas", last: "Pauwels", rNumber: "r0900019" },
  { key: "r", first: "Amber", last: "Michiels", rNumber: "r0900020" },
];

/**
 * Nog 84 leden, zodat de ploeg zo groot is als tegen de verkiezingen (90 tot
 * 100): om de tabel, het zoekveld en de filters op /admin/kiesploeg op ware
 * grootte te bekijken. Een vaste mix: per tien leden vier zonder Gmail met een
 * privéadres, één zonder Gmail zonder privéadres, en de rest nog zonder
 * account (de helft met een privéadres); een paar hebben een volwaardig account
 * van een vorig werkingsjaar. Een op zes heeft nog geen post.
 */
function bulkPeople(): DemoPerson[] {
  const firsts = ["Emma", "Louis", "Olivia", "Arthur", "Marie", "Jules", "Nina", "Victor", "Lena", "Finn", "Lisa", "Mats", "Julie", "Milan", "Sara", "Thomas", "Ines", "Robbe", "Febe", "Jasper", "Sofie", "Lars", "Charlotte", "Seppe"];
  const lasts = ["Janssens", "Vos", "Hendrickx", "Smets", "Aerts", "Wuyts", "Segers", "Leclercq", "Coppens", "Martens", "Vandamme", "Verhoeven", "Bosmans", "Claessens", "Lemmens", "Cools", "Thys", "Baert", "Stevens", "Wouters"];
  const posts = ["beheer", "marketing", "activiteiten", null, "marketing", "activiteiten"];
  const slug = (v: string) => v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, "");
  return Array.from({ length: 84 }, (_, i) => {
    const first = firsts[i % firsts.length];
    const last = lasts[(i * 5 + Math.floor(i / firsts.length)) % lasts.length];
    const address = `${slug(first)}.${slug(last)}`;
    const kind = i % 10;
    const account: DemoPerson["account"] =
      kind <= 4
        ? { email: `${address}@vtk.be`, ou: OU, state: "NO_GMAIL" }
        : kind === 9 && i < 40
          ? { email: `${address}@vtk.be`, ou: "/Praesidium", state: "FULL" }
          : undefined;
    const forwardTo = kind <= 3 || (kind >= 5 && i % 2 === 0) ? `${address}@gmail.demo` : null;
    return {
      key: `x${String(i).padStart(2, "0")}`,
      first,
      last,
      rNumber: `r09010${String(i).padStart(2, "0")}`,
      account,
      kiesploeg: { post: posts[i % posts.length], forwardTo },
    };
  });
}
PEOPLE.push(...bulkPeople());

const POSTS = [
  { code: "g5", name: "G5", isG5: true },
  { code: "beheer", name: "Beheer", isG5: false },
  { code: "marketing", name: "Marketing", isG5: false },
  { code: "activiteiten", name: "Activiteiten", isG5: false },
];

/**
 * Het adres op de site, zoals een lid het zou hebben: `amber.michiels@kiesploeg.demo`.
 * Een naamgenoot krijgt een cijfer (`lotte.maes2`), zoals bij een echte botsing.
 */
const siteEmail = (p: DemoPerson): string => SITE_EMAILS.get(p.key) as string;
const SITE_EMAILS = new Map<string, string>();
function assignSiteEmails(people: readonly DemoPerson[]): void {
  const used = new Map<string, number>();
  for (const p of people) {
    const base = [p.first, p.last]
      .filter(Boolean)
      .join(".")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9.]/g, "");
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    SITE_EMAILS.set(p.key, `${base}${n > 1 ? n : ""}${DOMAIN}`);
  }
}
assignSiteEmails(PEOPLE);

async function reset(prisma: PrismaClient): Promise<void> {
  await prisma.mailGroup.deleteMany({
    where: { OR: [{ email: "epsilon@vtk.be" }, { email: { startsWith: "epsilon." } }] },
  });
  await prisma.kiesploeg.deleteMany({ where: { id: { startsWith: PREFIX } } });
  const epsilon = await prisma.mailGroupCategory.findMany({
    where: { name: "Epsilon", parent: { name: "Kiesploegen", parentId: null } },
    select: { id: true, parentId: true },
  });
  await prisma.mailGroupCategory.deleteMany({ where: { id: { in: epsilon.map((c) => c.id) } } });
  for (const parentId of new Set(epsilon.map((c) => c.parentId).filter((x): x is string => Boolean(x)))) {
    const left = await prisma.mailGroupCategory.count({ where: { parentId } });
    const lists = await prisma.mailGroup.count({ where: { categoryId: parentId } });
    if (left === 0 && lists === 0) await prisma.mailGroupCategory.delete({ where: { id: parentId } });
  }
  await prisma.user.deleteMany({ where: { email: { endsWith: DOMAIN } } });
  if (fs.existsSync(FAKE_FILE)) fs.rmSync(FAKE_FILE);
}

function fakeUser(email: string, givenName: string, familyName: string, ou: string) {
  return {
    id: `fake-${email.replace(/[^a-z0-9]/g, "")}`,
    primaryEmail: email,
    name: { givenName, familyName, fullName: `${givenName} ${familyName}` },
    orgUnitPath: ou,
    suspended: false,
    aliases: [] as string[],
    sendAs: [{ sendAsEmail: email, isDefault: true, isPrimary: true, verificationStatus: "accepted" }],
    forwarding: [] as unknown[],
    autoForwarding: { enabled: false },
  };
}

async function main(): Promise<void> {
  assertLocalDatabase();
  const prisma = new PrismaClient();
  try {
    await reset(prisma);
    if (process.argv.includes("--reset")) {
      console.log("Opgeruimd.");
      return;
    }

    const year = currentWorkingYear();
    const groups = await prisma.group.findMany({ where: { code: { in: ["GROEP5", "IT"] } }, select: { id: true, code: true } });
    const groupId = (code: string) => groups.find((g) => g.code === code)?.id;

    const kiesploeg = await prisma.kiesploeg.create({
      data: {
        id: `${PREFIX}-epsilon`,
        code: "epsilon",
        workingYear: year + 1,
        formalName: "Kiesploeg Epsilon",
        orgUnitPath: OU,
        posts: { create: POSTS.map((p, order) => ({ id: `${PREFIX}-post-${p.code}`, ...p, order })) },
      },
    });

    const users = new Map<string, string>();
    for (const p of PEOPLE) {
      const user = await prisma.user.create({
        data: {
          id: `${PREFIX}-user-${p.key}`,
          email: siteEmail(p),
          name: p.last ? `${p.first} ${p.last}` : p.first,
          firstName: p.first,
          lastName: p.last,
          rNumber: p.rNumber,
          ...(p.account
            ? {
                googleEmail: p.account.email,
                googleUserId: `fake-${p.account.email.replace(/[^a-z0-9]/g, "")}`,
                googleLinkedAt: new Date(),
                googleAccountState: p.account.state,
              }
            : {}),
        },
      });
      users.set(p.key, user.id);
      const gid = p.praesidium ? groupId(p.praesidium) : undefined;
      if (gid) await prisma.groupMembership.create({ data: { groupId: gid, userId: user.id, year } });
      if (p.kiesploeg) {
        await prisma.kiesploegMember.create({
          data: {
            kiesploegId: kiesploeg.id,
            userId: user.id,
            postId: p.kiesploeg.post ? `${PREFIX}-post-${p.kiesploeg.post}` : null,
            forwardTo: p.kiesploeg.forwardTo,
            function: p.kiesploeg.function ?? null,
            role: p.kiesploeg.function === "PRAESES" ? "LEAD" : "MEMBER",
          },
        });
      }
    }

    // Een lijst van voor de categorieën: staat onderaan bij de losse adressen
    // tot "Standaardlijsten aanmaken" ze bij Kiesploegen › Epsilon zet.
    await prisma.mailGroup.create({
      data: {
        email: "epsilon.g5@vtk.be",
        name: "G5 (Kiesploeg Epsilon)",
        description: "Met de hand aangemaakt, nog zonder categorie.",
        sources: { create: [{ kiesploegPostId: `${PREFIX}-post-g5` }] },
      },
    });

    const store = {
      users: [
        fakeUser("it@vtk.be", "IT", "VTK", "/"),
        // Het adres dat Jan Peeters (h) zou krijgen, is al van een oud-lid.
        fakeUser("jan.peeters@vtk.be", "Jan", "Peeters", "/Oude Zakken"),
        ...PEOPLE.filter((p) => p.account).map((p) =>
          fakeUser(p.account!.email, p.first, p.last ?? "", p.account!.ou),
        ),
      ],
      groups: [],
      gmailOffOrgUnits: [OU],
      log: [],
    };
    fs.writeFileSync(FAKE_FILE, `${JSON.stringify(store, null, 2)}\n`);

    const paste = [
      "r0900013",
      "Hanne Mertens\thanne.mertens@gmail.demo",
      `Kobe Lambrechts <${siteEmail(PEOPLE.find((p) => p.key === "m")!)}>, kobe.l@outlook.demo`,
      `r0900016\tJana Dubois\t${siteEmail(PEOPLE.find((p) => p.key === "n")!)}\tjana@gmail.demo`,
      "Thibault Van den Broeck",
      "Lotte Maes\tlotte.maes@gmail.demo",
      "Iemand Onbekend\tonbekend@gmail.demo",
      "r0900003\tarne.nieuw@gmail.demo",
    ].join("\n");

    console.log(`Kiesploeg Epsilon staat klaar op /admin/kiesploeg (werkingsjaar ${year + 1}).`);
    console.log(`Nagebootste Workspace: ${FAKE_FILE}`);
    console.log("Zet GOOGLE_FAKE=1 in .env en herstart de server als dat nog niet zo is.\n");
    console.log("Om te plakken bij Leden toevoegen (de laatste regel werkt het privéadres van Arne bij):\n");
    console.log(paste);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
