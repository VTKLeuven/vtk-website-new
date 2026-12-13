-- Easter eggs van Blokken in de admin in plaats van op naam in de code (december 2026):
-- koppels die op de groepsfoto van het praesidium hand in hand staan, en het lint van een
-- andere kring voor zijn praeses.

-- CreateTable
CREATE TABLE "StudyCouple" (
    "userId" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyCouple_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "StudyKringSash" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyKringSash_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "StudyCouple_partnerId_idx" ON "StudyCouple"("partnerId");

-- AddForeignKey
ALTER TABLE "StudyCouple" ADD CONSTRAINT "StudyCouple_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyCouple" ADD CONSTRAINT "StudyCouple_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyKringSash" ADD CONSTRAINT "StudyKringSash_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
