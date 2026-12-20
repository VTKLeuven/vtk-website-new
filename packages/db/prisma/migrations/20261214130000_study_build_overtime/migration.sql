-- Overuren als gebouw (december 2026): wie langer zat dan zijn timer of pomodoro, maakt van
-- die tijd een tweede gebouw. Het wijst naar het gebouw waar de sessies bij horen en gaat
-- mee weg wanneer dat weggegooid wordt. Hoogstens één per gebouw.

-- AlterTable
ALTER TABLE "StudyBuild" ADD COLUMN "overtimeOfId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "StudyBuild_overtimeOfId_key" ON "StudyBuild"("overtimeOfId");

-- AddForeignKey
ALTER TABLE "StudyBuild" ADD CONSTRAINT "StudyBuild_overtimeOfId_fkey" FOREIGN KEY ("overtimeOfId") REFERENCES "StudyBuild"("id") ON DELETE CASCADE ON UPDATE CASCADE;
