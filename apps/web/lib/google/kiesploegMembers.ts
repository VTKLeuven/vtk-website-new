import "server-only";

import { prisma, searchUsers } from "@vtk/db";
import { parseMemberLines, pickPrivateAddress, sameName } from "./kiesploeg";

/**
 * Een geplakte ledenlijst omzetten naar leden van de site, voor "Leden
 * toevoegen" op /admin/kiesploeg.
 *
 * De ploeg komt meestal binnen als een rekenblad of de antwoorden van een
 * Google-formulier: naam, r-nummer, studentenadres en privéadres. Eén voor één
 * opzoeken en toevoegen duurde bij zestig mensen een avond. Dit leest de hele
 * lijst in één keer en toont per regel wie het werd, zodat een mens enkel nog
 * de twijfelgevallen moet kiezen.
 *
 * Per regel, in deze volgorde:
 * 1. een r-nummer of een adres dat een lid van de site is (`User.email` of
 *    `User.googleEmail`): dat lid, zonder twijfel;
 * 2. anders de naam, via dezelfde zoekfunctie als de zoekbalk; bij meerdere
 *    treffers wint een exacte naam, en anders kiest de beheerder;
 * 3. een adres dat van niemand is en niet op het eigen domein staat, is het
 *    privéadres (`KiesploegMember.forwardTo`).
 *
 * Zonder `kiesploegId` is het gewoon een lijst mensen: zo plakt het bestuur ook de leden van
 * een kring bij de kringlinten (Admin › Website › App › Easter eggs).
 */

export type ResolvedUser = {
  id: string;
  name: string;
  email: string;
  rNumber: string | null;
  googleEmail: string | null;
};

export type ResolvedEntry = {
  /** De regel zoals ze geplakt werd. */
  line: string;
  status: "matched" | "ambiguous" | "notFound";
  user: ResolvedUser | null;
  /** Bij `ambiguous`: de kandidaten, waaruit de beheerder kiest. */
  options: ResolvedUser[];
  /** Het privéadres op die regel, of `null`. */
  forwardTo: string | null;
  /** Zit dit lid al in de ploeg? Dan werkt toevoegen enkel post en privéadres bij. */
  alreadyMember: boolean;
};

const USER_SELECT = { id: true, name: true, email: true, rNumber: true, googleEmail: true } as const;

export async function resolveMemberLines(input: {
  text: string;
  kiesploegId?: string;
  domain: string;
}): Promise<ResolvedEntry[]> {
  const parsed = parseMemberLines(input.text).slice(0, 300);
  if (parsed.length === 0) return [];

  const rNumbers = [...new Set(parsed.flatMap((p) => p.rNumbers))];
  const emails = [...new Set(parsed.flatMap((p) => p.emails))];
  const [byRNumber, byEmail, existing] = await Promise.all([
    rNumbers.length
      ? prisma.user.findMany({
          where: {
            active: true,
            deletedAt: null,
            OR: rNumbers.map((r) => ({ rNumber: { equals: r, mode: "insensitive" as const } })),
          },
          select: USER_SELECT,
        })
      : [],
    emails.length
      ? prisma.user.findMany({
          where: {
            active: true,
            deletedAt: null,
            OR: emails.flatMap((e) => [
              { email: { equals: e, mode: "insensitive" as const } },
              { googleEmail: { equals: e, mode: "insensitive" as const } },
            ]),
          },
          select: USER_SELECT,
        })
      : [],
    input.kiesploegId
      ? prisma.kiesploegMember.findMany({ where: { kiesploegId: input.kiesploegId }, select: { userId: true } })
      : [],
  ]);
  const members = new Set(existing.map((m) => m.userId));

  const userFor = {
    rNumber: (r: string) => byRNumber.find((u) => u.rNumber?.toLowerCase() === r) ?? null,
    email: (e: string) =>
      byEmail.find((u) => u.email.toLowerCase() === e || u.googleEmail?.toLowerCase() === e) ?? null,
  };

  const out: ResolvedEntry[] = [];
  const seen = new Map<string, ResolvedEntry>();
  const push = (entry: ResolvedEntry) => {
    // Twee regels voor dezelfde persoon (een naam en later zijn r-nummer): één
    // rij, met het privéadres van wie het er een gaf.
    const id = entry.user?.id;
    if (id && seen.has(id)) {
      const earlier = seen.get(id) as ResolvedEntry;
      earlier.forwardTo ??= entry.forwardTo;
      return;
    }
    if (id) seen.set(id, entry);
    out.push(entry);
  };

  for (const line of parsed) {
    const found = new Map<string, ResolvedUser>();
    for (const r of line.rNumbers) {
      const user = userFor.rNumber(r);
      if (user) found.set(user.id, user);
    }
    const ownAddresses = new Set<string>();
    for (const e of line.emails) {
      const user = userFor.email(e);
      if (user) {
        found.set(user.id, user);
        ownAddresses.add(e);
      }
    }
    const forwardTo = pickPrivateAddress(line.emails, ownAddresses, input.domain);

    if (found.size > 0) {
      const users = [...found.values()];
      // Meer dan één lid op een regel: een lijst adressen met komma's ertussen,
      // zoals je ze in admin.google.com plakt. Dan is elk adres een persoon, en
      // weten we niet van wie een privéadres zou zijn.
      for (const user of users) {
        push({
          line: line.line,
          status: "matched",
          user,
          options: [],
          forwardTo: users.length === 1 ? forwardTo : null,
          alreadyMember: members.has(user.id),
        });
      }
      continue;
    }

    if (!line.name || line.name.length < 2) {
      push({ line: line.line, status: "notFound", user: null, options: [], forwardTo, alreadyMember: false });
      continue;
    }

    const hits: ResolvedUser[] = (
      await prisma.user.findMany({
        where: { id: { in: (await searchUsers(line.name, { limit: 8, db: prisma })).map((u) => u.id) } },
        select: USER_SELECT,
        orderBy: { name: "asc" },
      })
    );
    const exact = hits.filter((u) => sameName(u.name, line.name));
    const pick = exact.length === 1 ? exact[0] : hits.length === 1 ? hits[0] : null;
    if (pick) {
      push({
        line: line.line,
        status: "matched",
        user: pick,
        options: [],
        forwardTo,
        alreadyMember: members.has(pick.id),
      });
    } else {
      push({
        line: line.line,
        status: hits.length ? "ambiguous" : "notFound",
        user: null,
        options: exact.length > 1 ? exact : hits,
        forwardTo,
        alreadyMember: false,
      });
    }
  }

  return out;
}
