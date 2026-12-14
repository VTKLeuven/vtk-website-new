-- Bezoeken aan vtk.be/app per bron (december 2026): via welke verkorte link (on.vtk.be/app-d
-- voor Discord, on.vtk.be/app voor Instagram) of rechtstreeks (de QR-code op de affiches).
-- Nieuwe tabel, dus geen bestaande rijen; de kliks van voor vandaag staan enkel als totaal
-- in "ShortLink"."clicks" en hebben geen datum.

-- CreateTable
CREATE TABLE "AppPageVisit" (
    "id" TEXT NOT NULL,
    "via" TEXT,
    "platform" TEXT NOT NULL,
    "inApp" TEXT,
    "toStore" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppPageVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AppPageVisit_createdAt_idx" ON "AppPageVisit"("createdAt");
