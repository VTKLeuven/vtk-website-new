import "server-only";

import { prisma } from "@vtk/db";

import { requireSession } from "@/lib/session";
import { burgieclanConfig } from "./client";
import { HEADER_SIGNATURE, verifyBurgieclanRequest, type BurgieclanIdentity } from "./signature";

/**
 * Het lid waarvoor Burgieclan spreekt: op de `sub` van de SSO, anders op het
 * universitaire adres. Een verwijderd account telt niet. Hetzelfde als bij de
 * peilingen (`app/api/burgieclan/v1/polls`).
 */
export async function findBurgieclanMember(identity: BurgieclanIdentity): Promise<string | null> {
  const select = { id: true, deletedAt: true } as const;
  const user =
    (await prisma.user.findUnique({ where: { id: identity.sub }, select })) ??
    (await prisma.user.findFirst({ where: { email: { equals: identity.email, mode: "insensitive" } }, select }));
  return user && !user.deletedAt ? user.id : null;
}

/**
 * Wie er vraagt op een route van Samen blokken (`/api/app/v1/studeren/*`): de
 * sessie van de app, of een lid namens wie Burgieclan spreekt.
 *
 * **Blokken staat ook op Burgieclan** (december 2026), als tabblad in de browser
 * met dezelfde stad, groepen en sessies. Daar is geen sessiecookie van vtk.be:
 * de backend van Burgieclan vraagt namens het lid, ondertekend met het gedeelde
 * geheim, zoals bij de peilingen en de timer van de Blok-kalender. In plaats van
 * twintig routes na te bouwen onder `/api/burgieclan/v1`, aanvaarden de routes
 * van de app die handtekening ook, en enkel zij: elders blijft een handtekening
 * van Burgieclan niets waard.
 *
 * Ondertekend wordt het pad **met** de query (`?periode=week`, `?lid=...`), zodat
 * een aanvraag niet met een andere query hergebruikt kan worden. Een aanvraag met
 * de kop `X-Vtk-Signature` die niet klopt, valt niet terug op een cookie: wie de
 * kop zet, is Burgieclan of niemand.
 *
 * Geeft dezelfde vorm als `requireSession()` voor wat de routes lezen
 * (`session.user.id`), en gooit `UNAUTHENTICATED` zoals die.
 */
export async function requireStudyMember(request: Request): Promise<{ user: { id: string } }> {
  if (!request.headers.has(HEADER_SIGNATURE)) return requireSession();

  const config = burgieclanConfig();
  if (!config) throw new Error("UNAUTHENTICATED");

  const url = new URL(request.url);
  const identity = verifyBurgieclanRequest({
    secret: config.secret,
    method: request.method,
    path: url.pathname + url.search,
    // Een kopie: de route leest de body daarna zelf nog.
    body: await request.clone().text(),
    headers: request.headers,
  });
  if (!identity) {
    console.warn(`[burgieclan] handtekening op ${url.pathname} klopt niet`);
    throw new Error("UNAUTHENTICATED");
  }

  const id = await findBurgieclanMember(identity);
  if (!id) throw new Error("UNAUTHENTICATED");
  return { user: { id } };
}
