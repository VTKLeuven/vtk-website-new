-- Aanvragen uit het depot van de provincie (D14): een nieuwe tabel naast de
-- materiaal- en flesserkelijnen van een aanvraag. Er komt geen kolom bij op een
-- bestaande tabel, dus een bestaande aanvraag verandert niet: ze heeft gewoon
-- geen depotlijnen.

-- CreateTable
CREATE TABLE "UitleenDepotLine" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "provincieItemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "rentMagicId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "requestedQuantity" INTEGER,
    "note" TEXT,
    "adminNote" TEXT,
    "lineStatus" "UitleenLineStatus" NOT NULL DEFAULT 'REQUESTED',
    "warehouse" TEXT,
    "orderedAt" TIMESTAMPTZ(3),
    "orderedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "UitleenDepotLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UitleenDepotLine_reservationId_idx" ON "UitleenDepotLine"("reservationId");

-- CreateIndex
CREATE INDEX "UitleenDepotLine_provincieItemId_idx" ON "UitleenDepotLine"("provincieItemId");

-- CreateIndex
CREATE INDEX "UitleenDepotLine_lineStatus_orderedAt_idx" ON "UitleenDepotLine"("lineStatus", "orderedAt");

-- AddForeignKey
ALTER TABLE "UitleenDepotLine" ADD CONSTRAINT "UitleenDepotLine_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "UitleenReservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UitleenDepotLine" ADD CONSTRAINT "UitleenDepotLine_provincieItemId_fkey" FOREIGN KEY ("provincieItemId") REFERENCES "ProvincieItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UitleenDepotLine" ADD CONSTRAINT "UitleenDepotLine_orderedById_fkey" FOREIGN KEY ("orderedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

