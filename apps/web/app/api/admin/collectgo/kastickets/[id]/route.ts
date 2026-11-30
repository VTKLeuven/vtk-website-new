import { NextResponse } from "next/server";
import { prisma } from "@vtk/db";
import { getObjectStream, objectResponse } from "@vtk/storage";
import { contentDisposition } from "@/lib/contentDisposition";
import { authErrorResponse } from "@/lib/session";
import { canTouchOrder, requireCollectGoAccess } from "@/lib/collectgo/access";
import { KASTICKET_PREFIX } from "@/lib/collectgo/sync";

export const runtime = "nodejs";

/**
 * Een kasticket-PDF, achter een login. Zelfde reden als het bonnetje van een
 * rekening (`/api/admin/rekeningen/[id]/bon`): `/api/media` vraagt niets, en
 * een kasticket hoort niet open op het net. Beheer ziet elk kasticket; een post
 * enkel dat van een bestelling die zij meldde.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let access;
  try {
    access = await requireCollectGoAccess("order");
  } catch (error) {
    return authErrorResponse(error);
  }
  const { id } = await context.params;
  const receipt = await prisma.collectGoReceipt.findUnique({ where: { id }, select: { pdfKey: true, pdfName: true, orderNumber: true } });
  if (!receipt) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!access.canManage) {
    const order = receipt.orderNumber
      ? await prisma.collectGoOrder.findUnique({ where: { orderNumber: receipt.orderNumber }, select: { groupId: true, createdById: true } })
      : null;
    if (!order || !canTouchOrder(access, order)) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }
  if (!receipt.pdfKey.startsWith(`${KASTICKET_PREFIX}/`)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const range = request.headers.get("range");
  try {
    const object = await getObjectStream(receipt.pdfKey, range);
    return objectResponse(request, object.stream, () => {
      const headers = new Headers();
      headers.set("content-type", "application/pdf");
      if (object.contentLength != null) headers.set("content-length", String(object.contentLength));
      if (object.contentRange) headers.set("content-range", object.contentRange);
      if (object.etag) headers.set("etag", object.etag);
      headers.set("accept-ranges", "bytes");
      headers.set("x-content-type-options", "nosniff");
      headers.set("referrer-policy", "no-referrer");
      const download = new URL(request.url).searchParams.get("download") === "1";
      headers.set("content-disposition", contentDisposition(download ? "attachment" : "inline", receipt.pdfName || "kasticket.pdf"));
      headers.set("cache-control", "private, max-age=300");
      return { status: object.contentRange ? 206 : 200, headers };
    });
  } catch {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
}
