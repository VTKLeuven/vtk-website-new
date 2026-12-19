import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import { flesserkeFor } from "@/lib/bo/budget/flesserke";
import { loadFlesserkeStock } from "@/lib/bo/budget/flesserkeStock";

/**
 * M9: de voorraad van het flesserke naast een budget, uit de tabellen van de
 * uitleendienst. Vrij is voorraad min wat open aanvragen reserveren, zoals de
 * uitleendienst rekent (D1); een geannuleerde aanvraag geeft vrij.
 */
describe("het flesserke bij een budget", () => {
  const tag = randomUUID().slice(0, 8);
  const userId = randomUUID();
  const itemId = randomUUID();
  const productId = `30744573${String(parseInt(tag.slice(0, 6), 16)).padStart(8, "0")}`;
  const productKey = `test cola ${tag}`;

  beforeAll(async () => {
    await prisma.user.create({ data: { id: userId, name: "BO Flesserke", email: `bo-flesserke-${tag}@vtk.test` } });
    await prisma.uitleenFlesserkeItem.create({
      data: {
        id: itemId,
        name: `Cola ${tag}`,
        brand: "TEST",
        quantity: 10,
        colruytUrl: `https://www.collectandgo.be/nl/zoek?searchTerm=cola#pdp_${productId}`,
      },
    });
    await prisma.collectEnGoProductMatch.create({
      data: { productKey, productName: `TEST Cola ${tag}`, flesserkeItemId: itemId },
    });
    const base = {
      userId,
      eventName: `TEST BO flesserke ${tag}`,
      pickupDate: new Date("2032-03-01"),
      returnDate: new Date("2032-03-02"),
      totalPriceCents: 0,
      totalDepositCents: 0,
    };
    await prisma.uitleenReservation.create({
      data: { ...base, status: "REQUESTED", flesserkeLines: { create: { flesserkeItemId: itemId, itemName: "Cola", quantity: 3 } } },
    });
    await prisma.uitleenReservation.create({
      data: { ...base, status: "CANCELLED", flesserkeLines: { create: { flesserkeItemId: itemId, itemName: "Cola", quantity: 5 } } },
    });
  });

  afterAll(async () => {
    const reservations = await prisma.uitleenReservation.findMany({ where: { userId }, select: { id: true } });
    const ids = reservations.map((r) => r.id);
    await prisma.uitleenFlesserkeLine.deleteMany({ where: { reservationId: { in: ids } } });
    await prisma.uitleenReservation.deleteMany({ where: { id: { in: ids } } });
    await prisma.collectEnGoProductMatch.deleteMany({ where: { productKey } });
    await prisma.uitleenFlesserkeItem.deleteMany({ where: { id: itemId } });
    await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("rekent vrij als voorraad min open aanvragen, en kent het product op link en op naam", async () => {
    const stock = await loadFlesserkeStock();
    const item = stock.items.find((i) => i.id === itemId);
    expect(item).toMatchObject({ available: 7, productIds: [productId] });
    expect(item?.keys).toContain(productKey);

    const byLink = flesserkeFor(
      { id: "r", name: "Frisdrank", source: { type: "collectgo", url: `https://www.collectandgo.be/x?productId=${productId}` } },
      stock
    );
    expect(byLink?.id).toBe(itemId);
    const byName = flesserkeFor({ id: "r", name: `TEST Cola ${tag}`, source: { type: "collectgo" } }, stock);
    expect(byName?.id).toBe(itemId);
  });
});
