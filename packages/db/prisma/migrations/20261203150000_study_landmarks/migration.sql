-- De grote bouwwerken van Samen blokken: welk een lid koos, en welke sessie eraan
-- meetelde. Enkel nieuwe kolommen; tijd van voor de keuze telt nergens mee.

-- AlterTable
ALTER TABLE "StudyProfile" ADD COLUMN     "landmark" TEXT;

-- AlterTable
ALTER TABLE "StudySession" ADD COLUMN     "landmark" TEXT;
