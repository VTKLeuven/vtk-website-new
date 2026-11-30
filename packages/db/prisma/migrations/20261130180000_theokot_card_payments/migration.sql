-- Betalen met de SumUp Solo aan de afhaalbalie. Zie docs/design-decisions.md,
-- "Afhaalbalie: betalen met SumUp".
--
-- Bestaande rijen: elke balie-pc krijgt NULL als Solo, dus zonder kaartlezer,
-- tot iemand er in Theokot › Instellingen een kiest; de balie toont dan geen
-- kaartknop, zoals voordien. De tabel met kaartbetalingen begint leeg.

-- CreateEnum
CREATE TYPE "TheokotCardPaymentStatus" AS ENUM ('PENDING', 'SUCCESSFUL', 'FAILED', 'CANCELLED');

-- AlterTable
ALTER TABLE "TheokotCounterDevice" ADD COLUMN     "sumupReaderId" TEXT,
ADD COLUMN     "sumupReaderName" TEXT;

-- CreateTable
CREATE TABLE "TheokotCardPayment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "deviceId" TEXT,
    "readerId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" "TheokotCardPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "clientTransactionId" TEXT,
    "transactionCode" TEXT,
    "failureReason" TEXT,
    "startedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "TheokotCardPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TheokotCardPayment_clientTransactionId_key" ON "TheokotCardPayment"("clientTransactionId");

-- CreateIndex
CREATE INDEX "TheokotCardPayment_orderId_status_idx" ON "TheokotCardPayment"("orderId", "status");

-- CreateIndex
CREATE INDEX "TheokotCardPayment_status_createdAt_idx" ON "TheokotCardPayment"("status", "createdAt");

-- CreateIndex
CREATE INDEX "TheokotCardPayment_deviceId_idx" ON "TheokotCardPayment"("deviceId");

-- CreateIndex
CREATE INDEX "TheokotCardPayment_startedById_idx" ON "TheokotCardPayment"("startedById");

-- AddForeignKey
ALTER TABLE "TheokotCardPayment" ADD CONSTRAINT "TheokotCardPayment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "TheokotOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TheokotCardPayment" ADD CONSTRAINT "TheokotCardPayment_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "TheokotCounterDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TheokotCardPayment" ADD CONSTRAINT "TheokotCardPayment_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

