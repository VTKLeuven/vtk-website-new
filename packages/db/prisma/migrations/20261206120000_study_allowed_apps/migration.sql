-- De toegelaten apps bij het slot, voor groepsgenoten.
ALTER TABLE "StudyProfile" ADD COLUMN "allowedApps" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "StudyProfile" ADD COLUMN "allowedAppCount" INTEGER;
