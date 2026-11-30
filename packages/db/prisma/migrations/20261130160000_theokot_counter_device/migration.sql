-- De balie-pc van Theokot: een pc die één keer gekoppeld wordt en daarna de
-- afhaalbalie opent zonder dat iemand ingelogd is. Zie docs/design-decisions.md,
-- "Afhaalbalie: de balie-pc".
--
-- Bestaande rijen: de twee nieuwe kolommen zijn nullable en blijven NULL bij
-- elke bestelling en bonnetjesafboeking van vóór deze migratie. Dat klopt: die
-- gingen allemaal langs een ingelogd account (`pickedUpById`,
-- `processedById`), er bestond nog geen balie-pc. De nieuwe tabel begint leeg.

-- AlterTable
ALTER TABLE "TheokotOrder" ADD COLUMN     "pickedUpByDeviceId" TEXT;

-- AlterTable
ALTER TABLE "TheokotVoucherRedemption" ADD COLUMN     "processedByDeviceId" TEXT;

-- CreateTable
CREATE TABLE "TheokotCounterDevice" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdById" TEXT,
    "lastSeenAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TheokotCounterDevice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TheokotCounterDevice_tokenHash_key" ON "TheokotCounterDevice"("tokenHash");

-- CreateIndex
CREATE INDEX "TheokotCounterDevice_revokedAt_idx" ON "TheokotCounterDevice"("revokedAt");

-- CreateIndex
CREATE INDEX "TheokotCounterDevice_createdById_idx" ON "TheokotCounterDevice"("createdById");

-- AddForeignKey
ALTER TABLE "TheokotOrder" ADD CONSTRAINT "TheokotOrder_pickedUpByDeviceId_fkey" FOREIGN KEY ("pickedUpByDeviceId") REFERENCES "TheokotCounterDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TheokotVoucherRedemption" ADD CONSTRAINT "TheokotVoucherRedemption_processedByDeviceId_fkey" FOREIGN KEY ("processedByDeviceId") REFERENCES "TheokotCounterDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TheokotCounterDevice" ADD CONSTRAINT "TheokotCounterDevice_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
