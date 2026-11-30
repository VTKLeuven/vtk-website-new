-- De praesidiumgroep van Blokken: wie op een post staat, zit er vanzelf in. Deze
-- kolom onthoudt het werkingsjaar waarin iemand eruit stapte. Bestaande profielen
-- krijgen NULL, en dat klopt: niemand kon er al uit stappen.
ALTER TABLE "StudyProfile" ADD COLUMN "praesidiumLeftYear" INTEGER;
