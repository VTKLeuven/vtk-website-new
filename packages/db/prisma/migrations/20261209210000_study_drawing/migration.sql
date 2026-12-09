-- Je eigen tekeningen als avatar in Samen blokken. Enkel nieuwe kolommen; wie er nog
-- geen bewaarde, heeft een lege lijst en houdt zijn avatar of profielfoto zoals voordien.

-- AlterTable
ALTER TABLE "StudyProfile" ADD COLUMN     "drawingSlot" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "drawings" TEXT[] DEFAULT ARRAY[]::TEXT[];
