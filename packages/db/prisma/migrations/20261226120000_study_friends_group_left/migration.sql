-- De groep "Vrienden" van Blokken: elk lid zit er vanzelf in met al zijn vrienden. Deze
-- kolom onthoudt wie eruit stapte. Bestaande profielen krijgen NULL: niemand kon er al
-- uit stappen.
ALTER TABLE "StudyProfile" ADD COLUMN "friendsGroupLeftAt" TIMESTAMPTZ(3);
