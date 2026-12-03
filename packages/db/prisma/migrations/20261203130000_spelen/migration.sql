-- Spelen in de app: de dagelijkse quiz, de beste scores per week en de uitdagingen
-- tussen vrienden. Zie apps/web/lib/spel/.

CREATE TABLE "SpelQuizAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "questionIds" TEXT[],
    "answers" INTEGER[],
    "correct" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "SpelQuizAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpelScore" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "week" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "achievedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpelScore_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpelDuel" (
    "id" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "seed" INTEGER NOT NULL,
    "challengerId" TEXT NOT NULL,
    "opponentId" TEXT NOT NULL,
    "challengerScore" INTEGER NOT NULL,
    "opponentScore" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "playedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SpelDuel_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SpelQuizAttempt_userId_date_key" ON "SpelQuizAttempt"("userId", "date");
CREATE INDEX "SpelQuizAttempt_date_idx" ON "SpelQuizAttempt"("date");
CREATE UNIQUE INDEX "SpelScore_userId_game_week_key" ON "SpelScore"("userId", "game", "week");
CREATE INDEX "SpelScore_game_week_idx" ON "SpelScore"("game", "week");
CREATE INDEX "SpelDuel_challengerId_createdAt_idx" ON "SpelDuel"("challengerId", "createdAt");
CREATE INDEX "SpelDuel_opponentId_createdAt_idx" ON "SpelDuel"("opponentId", "createdAt");

ALTER TABLE "SpelQuizAttempt" ADD CONSTRAINT "SpelQuizAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpelScore" ADD CONSTRAINT "SpelScore_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpelDuel" ADD CONSTRAINT "SpelDuel_challengerId_fkey" FOREIGN KEY ("challengerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpelDuel" ADD CONSTRAINT "SpelDuel_opponentId_fkey" FOREIGN KEY ("opponentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
