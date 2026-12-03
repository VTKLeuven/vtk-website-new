import { NextResponse } from "next/server";
import { prisma } from "@vtk/db";
import { requirePermission, authErrorResponse } from "@/lib/session";
import { addressMapCsv } from "@/lib/google/kiesploeg";
import { normaliseNamePart } from "@/lib/google/addresses";
import { addressMapMembers } from "@/lib/google/kiesploegAddressMap";

/**
 * De recipient address map van een kiesploeg als CSV: per account zonder Gmail
 * een regel `voornaam.naam@vtk.be, privé@adres`, om in de Admin console te
 * plakken (Gmail › Routing › Recipient address map, op de OU van de ploeg).
 *
 * Google heeft voor die routing geen API; dit bestand is het handwerk zo klein
 * mogelijk. Het bevat altijd de volledige lijst: wie het plakt, vervangt de
 * vorige inhoud. Zie docs/google-workspace.md, "Doorsturen naar het
 * privéadres".
 *
 * Het bestand bevat privéadressen; daarom enkel met `kiesploeg.manage`, en
 * nergens gecachet.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission("kiesploeg.manage");
  } catch (err) {
    return authErrorResponse(err);
  }

  const { id } = await params;
  const kiesploeg = await prisma.kiesploeg.findUnique({ where: { id }, select: { code: true } });
  if (!kiesploeg) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });

  const rows = await addressMapMembers(id);
  return new NextResponse(addressMapCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="kiesploeg-${normaliseNamePart(kiesploeg.code)}-address-map.csv"`,
      "cache-control": "no-store",
    },
  });
}
