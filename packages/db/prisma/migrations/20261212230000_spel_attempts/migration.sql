-- Sinds december 2026 speelt iedereen in een periode van de ranglijst dezelfde reeks
-- puzzels: je n-de poging is voor iedereen dezelfde. Deze teller zegt per lid, spel en
-- periode hoeveel pogingen er al begonnen zijn.

-- CreateTable
CREATE TABLE "SpelAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SpelAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SpelAttempt_userId_game_period_key" ON "SpelAttempt"("userId", "game", "period");

-- AddForeignKey
ALTER TABLE "SpelAttempt" ADD CONSTRAINT "SpelAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
