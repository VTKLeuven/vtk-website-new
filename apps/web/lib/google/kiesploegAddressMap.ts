import "server-only";

import { prisma } from "@vtk/db";
import type { AddressMapRow } from "./kiesploeg";

/**
 * Wie er in de recipient address map van een ploeg hoort: elk lid met een
 * account zonder Gmail (`NO_GMAIL`), met zijn privéadres. Een lid zonder
 * privéadres staat erbij met `forwardTo: null`: het scherm telt die, het
 * bestand laat ze weg (`addressMapCsv`).
 *
 * Volgt de staat die de sync zette en niet het lidmaatschap alleen: wie
 * intussen een post kreeg en volwaardig werd, staat niet meer in de OU, en een
 * mapping voor hem zou zijn eigen mailbox overslaan.
 */
export async function addressMapMembers(kiesploegId: string): Promise<AddressMapRow[]> {
  const members = await prisma.kiesploegMember.findMany({
    where: {
      kiesploegId,
      user: { googleEmail: { not: null }, googleAccountState: "NO_GMAIL", deletedAt: null },
    },
    select: { forwardTo: true, user: { select: { googleEmail: true } } },
  });
  return members.map((m) => ({ account: m.user.googleEmail as string, forwardTo: m.forwardTo }));
}
