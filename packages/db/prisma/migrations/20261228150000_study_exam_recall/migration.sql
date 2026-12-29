-- "Wat vroegen ze?": een uur na je examen vraagt de app welke vragen je nog weet.
ALTER TABLE "StudyExam" ADD COLUMN "subject" TEXT,
ADD COLUMN "duration" INTEGER,
ADD COLUMN "plannedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "recallPushedAt" TIMESTAMPTZ(3),
ADD COLUMN "recallSkippedAt" TIMESTAMPTZ(3);

-- Wat er al stond, stond er sinds het gemaakt werd.
UPDATE "StudyExam" SET "plannedAt" = "createdAt";

CREATE TABLE "StudyExamRecall" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "courseId" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "delivered" INTEGER NOT NULL DEFAULT 0,
    "eligible" BOOLEAN NOT NULL,
    "coins" INTEGER NOT NULL DEFAULT 0,
    "burgieclanId" INTEGER,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StudyExamRecall_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StudyExamRecall_examId_courseId_date_key" ON "StudyExamRecall"("examId", "courseId", "date");
CREATE INDEX "StudyExamRecall_nextAttemptAt_idx" ON "StudyExamRecall"("nextAttemptAt");
CREATE INDEX "StudyExamRecall_userId_period_idx" ON "StudyExamRecall"("userId", "period");

ALTER TABLE "StudyExamRecall" ADD CONSTRAINT "StudyExamRecall_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
