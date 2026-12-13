-- Wanneer elke pauze viel, zodat de tijdlijn in de statistieken ze toont en de langste
-- keer zonder pauze te rekenen is (december 2026). Een rij van daarvoor blijft NULL:
-- toen bewaarden we enkel de som (`pausedSeconds`), en wanneer die pauzes vielen, is
-- niet meer te weten. Een nieuwe rij krijgt een lege lijst.

-- AlterTable
ALTER TABLE "StudySession" ADD COLUMN "pauses" JSONB;
