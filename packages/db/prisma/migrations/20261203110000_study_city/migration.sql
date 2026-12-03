-- Samen blokken als pixelstad: gebouwen, muntjes, avatars en thema's, vrije dagen,
-- prestaties en berichten tussen groepsgenoten. En een link om vrienden te worden.
--
-- Enkel nieuwe tabellen en kolommen. Sessies van voordien krijgen geen gebouw en
-- geen muntjes: ze tellen mee in je tijd, maar niemand koos er een gebouw bij.

-- AlterTable
ALTER TABLE "StudySession" ADD COLUMN     "breakSeconds" INTEGER,
ADD COLUMN     "buildId" TEXT,
ADD COLUMN     "cycleOffset" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "cycleSkip" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "focusSeconds" INTEGER;

-- AlterTable
ALTER TABLE "StudyProfile" ADD COLUMN     "avatar" TEXT,
ADD COLUMN     "coins" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "theme" TEXT,
ADD COLUMN     "weeklyGoalMinutes" INTEGER;

-- CreateTable
CREATE TABLE "PlanningFriendLink" (
    "userId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanningFriendLink_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "StudyBuild" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "building" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3),
    "seconds" INTEGER,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "coins" INTEGER NOT NULL DEFAULT 0,
    "tasks" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyBuild_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyFreeDay" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "week" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyFreeDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyAchievement" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "achievedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyAchievement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyNudge" (
    "id" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT,
    "groupId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyNudge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlanningFriendLink_code_key" ON "PlanningFriendLink"("code");

-- CreateIndex
CREATE INDEX "StudyBuild_userId_startedAt_idx" ON "StudyBuild"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "StudyBuild_userId_endedAt_idx" ON "StudyBuild"("userId", "endedAt");

-- CreateIndex
CREATE UNIQUE INDEX "StudyItem_userId_item_key" ON "StudyItem"("userId", "item");

-- CreateIndex
CREATE UNIQUE INDEX "StudyFreeDay_userId_date_key" ON "StudyFreeDay"("userId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "StudyFreeDay_userId_week_key" ON "StudyFreeDay"("userId", "week");

-- CreateIndex
CREATE UNIQUE INDEX "StudyAchievement_userId_key_key" ON "StudyAchievement"("userId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "StudyNudge_slot_key" ON "StudyNudge"("slot");

-- CreateIndex
CREATE INDEX "StudyNudge_fromId_idx" ON "StudyNudge"("fromId");

-- CreateIndex
CREATE INDEX "StudyNudge_toId_kind_createdAt_idx" ON "StudyNudge"("toId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "StudySession_buildId_idx" ON "StudySession"("buildId");

-- AddForeignKey
ALTER TABLE "PlanningFriendLink" ADD CONSTRAINT "PlanningFriendLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudySession" ADD CONSTRAINT "StudySession_buildId_fkey" FOREIGN KEY ("buildId") REFERENCES "StudyBuild"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyBuild" ADD CONSTRAINT "StudyBuild_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyItem" ADD CONSTRAINT "StudyItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyFreeDay" ADD CONSTRAINT "StudyFreeDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyAchievement" ADD CONSTRAINT "StudyAchievement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyNudge" ADD CONSTRAINT "StudyNudge_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyNudge" ADD CONSTRAINT "StudyNudge_toId_fkey" FOREIGN KEY ("toId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

