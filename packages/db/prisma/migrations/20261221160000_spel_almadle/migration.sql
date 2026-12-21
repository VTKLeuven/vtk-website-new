-- Almadle in de app: per lid en per dag wanneer je het spel opende en klaar was,
-- hoeveel beurten en of je het raadde, voor een ranglijst bij je vrienden.
-- Nieuwe tabel, geen backfill.

CREATE TABLE "SpelAlmadle" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3),
    "finishedAt" TIMESTAMPTZ(3),
    "guesses" INTEGER,
    "won" BOOLEAN,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpelAlmadle_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SpelAlmadle_userId_date_key" ON "SpelAlmadle"("userId", "date");
CREATE INDEX "SpelAlmadle_date_idx" ON "SpelAlmadle"("date");

ALTER TABLE "SpelAlmadle" ADD CONSTRAINT "SpelAlmadle_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
