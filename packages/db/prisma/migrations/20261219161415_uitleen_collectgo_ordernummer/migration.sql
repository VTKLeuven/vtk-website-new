-- M10: het Collect&Go-ordernummer in de aanvraag.
--
-- Enkel toevoegen. `UitleenReservation.collectGoOrderNumber` is nullable: een
-- aanvraag van voor deze migratie krijgt NULL, en dat betekent "niet gevraagd",
-- niet "geen bestelling". Het scherm toont dan niets. `CollectEnGoOrder.reservationId`
-- is ook nullable: bestaande bestellingen hangen aan geen aanvraag, er is geen
-- backfill (er stond nergens een ordernummer om op te koppelen).

-- AlterTable
ALTER TABLE "UitleenReservation" ADD COLUMN     "collectGoOrderNumber" TEXT;

-- AlterTable
ALTER TABLE "CollectEnGoOrder" ADD COLUMN     "reservationId" TEXT;

-- CreateIndex
CREATE INDEX "UitleenReservation_collectGoOrderNumber_idx" ON "UitleenReservation"("collectGoOrderNumber");

-- CreateIndex
CREATE INDEX "CollectEnGoOrder_reservationId_idx" ON "CollectEnGoOrder"("reservationId");

-- AddForeignKey
ALTER TABLE "CollectEnGoOrder" ADD CONSTRAINT "CollectEnGoOrder_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "UitleenReservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
