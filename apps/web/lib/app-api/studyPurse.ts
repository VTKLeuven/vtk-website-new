import "server-only";

import type { Prisma } from "@prisma/client";

import { StudyShopError } from "@/lib/app-api/studyShopError";

/** Bakstenen betalen. Het saldo gaat nooit onder nul: de voorwaarde zit in de update zelf. */
export async function payStudyCoins(tx: Prisma.TransactionClient, userId: string, price: number): Promise<void> {
  const { count } = await tx.studyProfile.updateMany({
    where: { userId, coins: { gte: price } },
    data: { coins: { decrement: price } },
  });
  if (count === 0) throw new StudyShopError("NOT_ENOUGH_COINS");
}
