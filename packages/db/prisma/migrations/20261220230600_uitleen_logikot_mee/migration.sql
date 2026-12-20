-- Logikot (M28): Klaar en Mee per lijn, voor de loods, het depot en flesserke.
--
-- Enkel nieuwe, nullable kolommen; geen bestaande kolom verandert.
--
-- Wat bestaande rijen krijgen: NULL, dus "niet aangetikt". Dat is ook wat ze
-- waren: Mee bestond tot nu enkel op papier, en Klaar enkel voor een lijn uit
-- de loods (`preparedAt`, die blijft zoals ze is). Geen backfill.
--
-- Een aanvraag die al afgehaald is (PICKED_UP of RETURNED), toont op het scherm
-- elke lijn die meeging als Mee (en dus ook Klaar), afgeleid uit
-- `UitleenReservation.pickedUpAt` in `apps/logistiek/lib/logikot.ts`. Dat wordt
-- bewust niet weggeschreven: een afgeleide waarde in de kolom zou niet meer te
-- onderscheiden zijn van een vinkje dat iemand echt zette.
--
-- `takenAt` op `UitleenReservationLine` volgt `preparedAt` op dezelfde tabel
-- (TIMESTAMP(3)); de twee andere tabellen gebruiken al TIMESTAMPTZ(3).

-- AlterTable
ALTER TABLE "UitleenReservationLine" ADD COLUMN     "takenAt" TIMESTAMP(3),
ADD COLUMN     "takenById" TEXT;

-- AlterTable
ALTER TABLE "UitleenFlesserkeLine" ADD COLUMN     "preparedAt" TIMESTAMPTZ(3),
ADD COLUMN     "preparedById" TEXT,
ADD COLUMN     "takenAt" TIMESTAMPTZ(3),
ADD COLUMN     "takenById" TEXT;

-- AlterTable
ALTER TABLE "UitleenDepotLine" ADD COLUMN     "preparedAt" TIMESTAMPTZ(3),
ADD COLUMN     "preparedById" TEXT,
ADD COLUMN     "takenAt" TIMESTAMPTZ(3),
ADD COLUMN     "takenById" TEXT;

-- AddForeignKey
ALTER TABLE "UitleenReservationLine" ADD CONSTRAINT "UitleenReservationLine_takenById_fkey" FOREIGN KEY ("takenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UitleenFlesserkeLine" ADD CONSTRAINT "UitleenFlesserkeLine_preparedById_fkey" FOREIGN KEY ("preparedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UitleenFlesserkeLine" ADD CONSTRAINT "UitleenFlesserkeLine_takenById_fkey" FOREIGN KEY ("takenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UitleenDepotLine" ADD CONSTRAINT "UitleenDepotLine_preparedById_fkey" FOREIGN KEY ("preparedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UitleenDepotLine" ADD CONSTRAINT "UitleenDepotLine_takenById_fkey" FOREIGN KEY ("takenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

