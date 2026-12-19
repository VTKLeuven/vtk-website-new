-- Opmerkingen bij een aanvraag (M18, meeting december 2026).
--
-- Een nieuwe tabel en een nieuwe enum, en verder niets: bestaande aanvragen
-- krijgen nul opmerkingen, en `memberNote` en `adminNote` blijven staan waar ze
-- staan. Wat een aanvraag vroeger in die twee velden kreeg, wordt geen
-- opmerking; het blijft op de aanvraag zelf zichtbaar.

-- CreateEnum
CREATE TYPE "UitleenReservationNoteVisibility" AS ENUM ('TEAM', 'AANVRAGER');

-- CreateTable
CREATE TABLE "UitleenReservationNote" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "authorId" TEXT,
    "itemId" TEXT,
    "itemName" TEXT,
    "text" TEXT NOT NULL,
    "visibility" "UitleenReservationNoteVisibility" NOT NULL DEFAULT 'TEAM',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UitleenReservationNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UitleenReservationNote_reservationId_idx" ON "UitleenReservationNote"("reservationId");

-- CreateIndex
CREATE INDEX "UitleenReservationNote_authorId_idx" ON "UitleenReservationNote"("authorId");

-- AddForeignKey
ALTER TABLE "UitleenReservationNote" ADD CONSTRAINT "UitleenReservationNote_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "UitleenReservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UitleenReservationNote" ADD CONSTRAINT "UitleenReservationNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

