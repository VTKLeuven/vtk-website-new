-- M2: streepjescodes voor de flesserke-scanner.
--
-- Enkel toevoegen: een nieuwe tabel, dus nul rijen. Aan bestaande producten en
-- ladingen verandert niets; een product krijgt pas een code wanneer iemand die
-- de eerste keer scant en koppelt.

-- CreateTable
CREATE TABLE "UitleenFlesserkeBarcode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UitleenFlesserkeBarcode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UitleenFlesserkeBarcode_code_key" ON "UitleenFlesserkeBarcode"("code");

-- CreateIndex
CREATE INDEX "UitleenFlesserkeBarcode_itemId_idx" ON "UitleenFlesserkeBarcode"("itemId");

-- AddForeignKey
ALTER TABLE "UitleenFlesserkeBarcode" ADD CONSTRAINT "UitleenFlesserkeBarcode_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "UitleenFlesserkeItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

