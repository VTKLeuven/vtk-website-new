-- Je figuur in Samen blokken: jezelf als blokjesfiguur. Enkel een nieuwe kolom; wie er
-- nog geen bewaarde, heeft NULL en houdt zijn avatar of profielfoto zoals voordien.

-- AlterTable
ALTER TABLE "StudyProfile" ADD COLUMN     "look" JSONB;
