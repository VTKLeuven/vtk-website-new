-- Een verborgen gebouw van Blokken voor wie niet op een post van het praesidium staat
-- (december 2026), aangeduid onder Admin › Website › App › Easter eggs.

-- CreateTable
CREATE TABLE "StudySecretBuilding" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudySecretBuilding_pkey" PRIMARY KEY ("userId","key")
);

-- AddForeignKey
ALTER TABLE "StudySecretBuilding" ADD CONSTRAINT "StudySecretBuilding_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
