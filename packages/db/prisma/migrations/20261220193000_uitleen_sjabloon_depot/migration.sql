-- Sjablonen met materiaal uit het depot van de provincie (D15): een nieuwe tabel
-- naast `UitleenRequestTemplateLine`, die enkel items uit de loods kent. Er komt
-- geen kolom bij op een bestaande tabel, dus een bestaand sjabloon verandert
-- niet: het heeft gewoon geen depotlijnen en vult het formulier in zoals
-- voordien. Nieuwe tabel, dus nul rijen.
--
-- Een artikel met sjabloonlijnen wis je niet (RESTRICT, zoals een item uit de
-- loods); de sync van de provincie wist sowieso niets en zet `missingSince`.
-- Een sjabloon weghalen neemt zijn depotlijnen mee (CASCADE).

-- CreateTable
CREATE TABLE "UitleenRequestTemplateDepotLine" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "provincieItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "UitleenRequestTemplateDepotLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UitleenRequestTemplateDepotLine_provincieItemId_idx" ON "UitleenRequestTemplateDepotLine"("provincieItemId");

-- CreateIndex
CREATE UNIQUE INDEX "UitleenRequestTemplateDepotLine_templateId_provincieItemId_key" ON "UitleenRequestTemplateDepotLine"("templateId", "provincieItemId");

-- AddForeignKey
ALTER TABLE "UitleenRequestTemplateDepotLine" ADD CONSTRAINT "UitleenRequestTemplateDepotLine_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "UitleenRequestTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UitleenRequestTemplateDepotLine" ADD CONSTRAINT "UitleenRequestTemplateDepotLine_provincieItemId_fkey" FOREIGN KEY ("provincieItemId") REFERENCES "ProvincieItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
