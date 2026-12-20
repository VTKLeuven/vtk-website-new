import { ZodError } from "zod";
import { NextResponse } from "next/server";
import {
  browserCheckoutUrl,
  orderAccessCookieName,
  orderAccessCookieOptions,
} from "@/lib/ticketing/access";
import { createRequestFingerprint } from "@/lib/ticketing/crypto";
import {
  readLimitedJson,
  RequestBodyTooLargeError,
  trustedClientIp,
} from "@/lib/ticketing/http";
import { createTicketCheckout, TicketCheckoutError } from "@/lib/ticketing/orders";
import { isTransientDatabaseError } from "@/lib/ticketing/transactions";
import { isAppRequest } from "@/lib/app-api/usage";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const raw = await readLimitedJson(request, 256 * 1024);
    const appRequest = isAppRequest(request);
    // Een bestelling uit de VTK-app heeft als herkomst altijd "app", wat de app
    // zelf ook meestuurt: zo telt ze in de ticketstatistieken en op Admin ›
    // Website › App als app-bestelling, ook bij een app die `source` nog niet kent.
    const input =
      appRequest && raw !== null && typeof raw === "object" && !Array.isArray(raw)
        ? { ...(raw as Record<string, unknown>), source: "app", sourceCampaign: null }
        : raw;
    const fingerprint = createRequestFingerprint(trustedClientIp(request));
    const checkout = await createTicketCheckout(input, fingerprint);
    const response = NextResponse.json(
      {
        orderId: checkout.orderId,
        orderNumber: checkout.orderNumber,
        // De VTK-app verwacht een volledige URL; in de browser houden we lokale
        // bestel- en Bancontact-paden relatief zodat de gastcookie op de huidige
        // host blijft werken.
        checkoutUrl: appRequest
          ? checkout.checkoutUrl
          : browserCheckoutUrl(checkout.checkoutUrl),
      },
      { status: 201 }
    );
    response.cookies.set(
      orderAccessCookieName(checkout.orderId),
      checkout.access,
      orderAccessCookieOptions(checkout.accessExpiresAt, request.headers.get("host"))
    );
    return response;
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return Response.json({ error: error.message }, { status: 413 });
    }
    if (error instanceof SyntaxError) {
      return Response.json({ error: "INVALID_JSON" }, { status: 400 });
    }
    if (error instanceof Error && error.message === "UNSUPPORTED_MEDIA_TYPE") {
      return Response.json({ error: error.message }, { status: 415 });
    }
    if (error instanceof ZodError) {
      return Response.json(
        { error: "INVALID_REQUEST", fields: error.flatten().fieldErrors },
        { status: 400 }
      );
    }
    if (error instanceof TicketCheckoutError) {
      const status = error.code === "TOO_MANY_RESERVATIONS"
        ? 429
        : error.code === "SOLD_OUT" ||
            error.code === "FREE_TICKET_LIMIT" ||
            error.code === "HONORARY_PRICE_USED" ||
            error.code === "HONORARY_TICKET_LIMIT" ||
            error.code === "ACCOUNT_TICKET_LIMIT" ||
            error.code === "PRESALE_SELF_ONLY"
          ? 409
          : 400;
      return Response.json({ error: error.code, field: error.field }, { status });
    }
    if (isTransientDatabaseError(error)) {
      // Geen fout van de koper en geen kapotte bestelling: het was te druk.
      // Zeg dat, zodat hij meteen opnieuw klikt in plaats van op te geven.
      console.warn("Ticket checkout too busy", error);
      return Response.json({ error: "BUSY" }, { status: 503, headers: { "Retry-After": "1" } });
    }
    console.error("Ticket checkout failed", error);
    return Response.json({ error: "CHECKOUT_FAILED" }, { status: 500 });
  }
}
