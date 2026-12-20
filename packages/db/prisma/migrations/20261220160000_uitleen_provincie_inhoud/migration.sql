-- De inhoud van een artikel van de provincie: de beschrijving, de foto's, de
-- eigenschappen en de handleidingen, elke sync opnieuw uit hun shop gelezen
-- (zie docs/provincie-uitleendienst.md).
--
-- Bestaande artikels: de nieuwe kolommen zijn NULL (beschrijving), een lege
-- lijst (foto's, eigenschappen, handleidingen) tot de volgende sync ze vult.
-- Tot dan toont de site wat ze vandaag toont: de eerste foto via `imageUrl`
-- bij RentMagic, en geen beschrijving. Er is niets af te leiden uit wat er al
-- staat, dus geen backfill.
--
-- De foto's krijgen een eigen tabel, per bron en niet per artikel: een set
-- toont de foto's van haar onderdelen, dus één foto hoort bij meer dan één
-- artikel. De kopie in de bucket staat er één keer, met haar volledige key.
-- Een nieuwe tabel, dus nul rijen: de eerste sync haalt de foto's op.

-- AlterTable
ALTER TABLE "ProvincieItem" ADD COLUMN     "attachments" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "description" TEXT,
ADD COLUMN     "imageSources" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "properties" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "ProvincieImage" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "unreferencedSince" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ProvincieImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProvincieImage_source_key" ON "ProvincieImage"("source");

-- CreateIndex
CREATE UNIQUE INDEX "ProvincieImage_key_key" ON "ProvincieImage"("key");
