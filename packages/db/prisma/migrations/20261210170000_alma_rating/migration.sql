-- Een score op vijf voor een Alma-gerecht, vanuit de app. Een nieuwe tabel: er verandert
-- niets aan wat er al stond.

-- CreateTable
CREATE TABLE "AlmaRating" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dishKey" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AlmaRating_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AlmaRating_dishKey_idx" ON "AlmaRating"("dishKey");

-- CreateIndex
CREATE UNIQUE INDEX "AlmaRating_userId_dishKey_key" ON "AlmaRating"("userId", "dishKey");

-- AddForeignKey
ALTER TABLE "AlmaRating" ADD CONSTRAINT "AlmaRating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
