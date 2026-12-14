-- Examens in Samen blokken (december 2026): een kopie van de blokkalender op Burgieclan,
-- succes wensen, en of je groepen je examens zien.
ALTER TABLE "StudyProfile" ADD COLUMN "shareExams" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "StudyExam" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "subjectLabel" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "time" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StudyExam_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StudyExamWish" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "message" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyExamWish_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StudyExam_userId_externalId_key" ON "StudyExam"("userId", "externalId");
CREATE INDEX "StudyExam_date_idx" ON "StudyExam"("date");
CREATE UNIQUE INDEX "StudyExamWish_examId_fromId_key" ON "StudyExamWish"("examId", "fromId");
CREATE INDEX "StudyExamWish_fromId_idx" ON "StudyExamWish"("fromId");

ALTER TABLE "StudyExam" ADD CONSTRAINT "StudyExam_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudyExamWish" ADD CONSTRAINT "StudyExamWish_examId_fkey" FOREIGN KEY ("examId") REFERENCES "StudyExam"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudyExamWish" ADD CONSTRAINT "StudyExamWish_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
