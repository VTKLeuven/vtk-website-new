-- Pomodoro waar je zelf pauze neemt (20 december 2026, intake #43): na een werkblok telt de
-- tijd door tot je op pauze drukt. Een bestaande rij blijft een gewone pomodoro.

-- AlterTable
ALTER TABLE "StudySession" ADD COLUMN "manualBreaks" BOOLEAN NOT NULL DEFAULT false;
