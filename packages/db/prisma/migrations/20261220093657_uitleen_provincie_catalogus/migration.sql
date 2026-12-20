-- De publieke catalogus van de provinciale uitleendienst Vlaams-Brabant (M24
-- deel A, D8): een nachtelijke momentopname van hun RentMagic-artikels, en de
-- koppeling met onze items.
--
-- Bestaande rijen: geen. Twee nieuwe tabellen, ze beginnen leeg en vullen zich
-- bij de eerste sync. Geen enkele bestaande tabel krijgt een kolom; een rit
-- (`UitleenTransportBooking`) en een item (`UitleenItem`) blijven wat ze waren.
-- Enkel toevoegen, zoals regel 5 van het werkplan vraagt.

-- CreateTable
CREATE TABLE "ProvincieItem" (
    "id" TEXT NOT NULL,
    "rentMagicId" TEXT NOT NULL,
    "slug" TEXT,
    "name" TEXT NOT NULL,
    "subtitle" TEXT,
    "brand" TEXT,
    "categoryId" INTEGER,
    "categoryName" TEXT,
    "subcategoryId" INTEGER,
    "subcategoryName" TEXT,
    "warehouses" TEXT[],
    "periodPrices" JSONB NOT NULL,
    "maxPerCustomer" INTEGER,
    "maxReservationDays" INTEGER,
    "imageUrl" TEXT,
    "itemUrl" TEXT NOT NULL,
    "firstSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL,
    "missingSince" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ProvincieItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProvincieItemMatch" (
    "id" TEXT NOT NULL,
    "provincieItemId" TEXT NOT NULL,
    "uitleenItemId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProvincieItemMatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProvincieItem_rentMagicId_key" ON "ProvincieItem"("rentMagicId");

-- CreateIndex
CREATE INDEX "ProvincieItem_categoryId_idx" ON "ProvincieItem"("categoryId");

-- CreateIndex
CREATE INDEX "ProvincieItem_missingSince_idx" ON "ProvincieItem"("missingSince");

-- CreateIndex
CREATE INDEX "ProvincieItemMatch_uitleenItemId_idx" ON "ProvincieItemMatch"("uitleenItemId");

-- CreateIndex
CREATE UNIQUE INDEX "ProvincieItemMatch_provincieItemId_uitleenItemId_key" ON "ProvincieItemMatch"("provincieItemId", "uitleenItemId");

-- AddForeignKey
ALTER TABLE "ProvincieItemMatch" ADD CONSTRAINT "ProvincieItemMatch_provincieItemId_fkey" FOREIGN KEY ("provincieItemId") REFERENCES "ProvincieItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProvincieItemMatch" ADD CONSTRAINT "ProvincieItemMatch_uitleenItemId_fkey" FOREIGN KEY ("uitleenItemId") REFERENCES "UitleenItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProvincieItemMatch" ADD CONSTRAINT "ProvincieItemMatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

