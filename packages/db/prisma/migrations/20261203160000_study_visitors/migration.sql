-- Wie er over je eiland wandelt en welke dag je die aantikte. Enkel een nieuwe tabel.

-- CreateTable
CREATE TABLE "StudyVisitorFind" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "coins" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyVisitorFind_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StudyVisitorFind_userId_key_date_key" ON "StudyVisitorFind"("userId", "key", "date");

-- AddForeignKey
ALTER TABLE "StudyVisitorFind" ADD CONSTRAINT "StudyVisitorFind_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
