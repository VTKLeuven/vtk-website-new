-- De rem op persoonlijke meldingen telt mails, geen gebeurtenissen (M21).
--
-- Bestaande rijen: `false`. Ze zijn hoogstens een paar minuten oud (de tabel
-- kwam er in de vorige migratie) en de rem kijkt maar een uur terug; wie in dat
-- uur al een mail kreeg, krijgt er hoogstens een extra.
ALTER TABLE "UitleenTeamNotice" ADD COLUMN "instantMailed" BOOLEAN NOT NULL DEFAULT false;
