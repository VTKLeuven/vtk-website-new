-- De laatste Blok Wrapped van een lid, zodat ze blijft staan wanneer zijn examens daarna nog
-- wijzigen. Bestaande profielen krijgen NULL: niemand kreeg er al een.
ALTER TABLE "StudyProfile" ADD COLUMN "wrapped" JSONB;
