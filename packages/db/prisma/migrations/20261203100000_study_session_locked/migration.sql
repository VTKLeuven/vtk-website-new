-- Samen blokken: stonden de andere apps op slot tijdens deze sessie?
--
-- Bestaande sessies: false, want het slot bestond niet. Dat kost niemand tijd in
-- de ranglijst: de regel geldt enkel voor sessies die begonnen na
-- STUDY_LOCK_REQUIRED_FROM (lib/app-api/study.ts).

ALTER TABLE "StudySession" ADD COLUMN "locked" BOOLEAN NOT NULL DEFAULT false;
