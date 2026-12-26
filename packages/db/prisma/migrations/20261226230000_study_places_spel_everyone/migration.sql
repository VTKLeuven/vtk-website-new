-- Een gebouw op je eiland verplaatsen. Bestaande gebouwen krijgen NULL en blijven op
-- volgorde van hun begin staan, zoals voordien.
ALTER TABLE "StudyBuild" ADD COLUMN "placeAt" TIMESTAMPTZ(3);

-- Wie niet in het algemene klassement van Spelen wil staan. Geen rij betekent zichtbaar.
CREATE TABLE "SpelProfile" (
    "userId" TEXT NOT NULL,
    "hiddenFromEveryone" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SpelProfile_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "SpelProfile" ADD CONSTRAINT "SpelProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
