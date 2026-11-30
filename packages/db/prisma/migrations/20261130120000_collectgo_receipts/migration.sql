-- Collect&Go: kastickets uit het Xtra-profiel van de kring en de bestellingen
-- die posten melden. Twee nieuwe tabellen, dus geen bestaande rij die iets
-- verandert. Zie docs/collectgo.md.

-- CreateTable
CREATE TABLE "CollectGoReceipt" (
    "id" TEXT NOT NULL,
    "xtraId" TEXT NOT NULL,
    "storeName" TEXT NOT NULL,
    "receiptDate" DATE NOT NULL,
    "purchasedAt" TIMESTAMPTZ(3),
    "totalCents" INTEGER NOT NULL,
    "orderNumber" TEXT,
    "orderNumberManual" BOOLEAN NOT NULL DEFAULT false,
    "ticketNumber" TEXT,
    "pdfKey" TEXT NOT NULL,
    "pdfName" TEXT NOT NULL,
    "parseError" TEXT,
    "importedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CollectGoReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectGoOrder" (
    "id" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "groupId" TEXT,
    "postLabel" TEXT NOT NULL,
    "calendarEventId" TEXT,
    "description" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CollectGoOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CollectGoReceipt_xtraId_key" ON "CollectGoReceipt"("xtraId");

-- CreateIndex
CREATE INDEX "CollectGoReceipt_orderNumber_idx" ON "CollectGoReceipt"("orderNumber");

-- CreateIndex
CREATE INDEX "CollectGoReceipt_receiptDate_idx" ON "CollectGoReceipt"("receiptDate");

-- CreateIndex
CREATE UNIQUE INDEX "CollectGoOrder_orderNumber_key" ON "CollectGoOrder"("orderNumber");

-- CreateIndex
CREATE INDEX "CollectGoOrder_groupId_idx" ON "CollectGoOrder"("groupId");

-- CreateIndex
CREATE INDEX "CollectGoOrder_calendarEventId_idx" ON "CollectGoOrder"("calendarEventId");

-- CreateIndex
CREATE INDEX "CollectGoOrder_createdById_idx" ON "CollectGoOrder"("createdById");

-- AddForeignKey
ALTER TABLE "CollectGoOrder" ADD CONSTRAINT "CollectGoOrder_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectGoOrder" ADD CONSTRAINT "CollectGoOrder_calendarEventId_fkey" FOREIGN KEY ("calendarEventId") REFERENCES "CalendarEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectGoOrder" ADD CONSTRAINT "CollectGoOrder_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

