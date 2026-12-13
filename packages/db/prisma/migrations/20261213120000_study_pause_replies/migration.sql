-- "Ik kom eraan!" op een vraag om pauze in Samen blokken (december 2026): wie meegaat,
-- staat hier met een rij per persoon, en wie pauze vroeg, krijgt een melding per rij.

-- CreateTable
CREATE TABLE "StudyPauseReply" (
    "id" TEXT NOT NULL,
    "nudgeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyPauseReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudyPauseReply_userId_idx" ON "StudyPauseReply"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "StudyPauseReply_nudgeId_userId_key" ON "StudyPauseReply"("nudgeId", "userId");

-- CreateIndex
CREATE INDEX "StudyNudge_groupId_kind_createdAt_idx" ON "StudyNudge"("groupId", "kind", "createdAt");

-- AddForeignKey
ALTER TABLE "StudyPauseReply" ADD CONSTRAINT "StudyPauseReply_nudgeId_fkey" FOREIGN KEY ("nudgeId") REFERENCES "StudyNudge"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyPauseReply" ADD CONSTRAINT "StudyPauseReply_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
