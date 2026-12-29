-- AlterTable
ALTER TABLE "StudyBuild" ADD COLUMN     "ruinCarts" INTEGER;

-- CreateTable
CREATE TABLE "StudyRuinCart" (
    "buildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyRuinCart_pkey" PRIMARY KEY ("buildId","userId")
);

-- CreateTable
CREATE TABLE "StudyWall" (
    "groupId" TEXT NOT NULL,
    "scale" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyWall_pkey" PRIMARY KEY ("groupId")
);

-- CreateTable
CREATE TABLE "StudyWallPixel" (
    "groupId" TEXT NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "color" INTEGER NOT NULL,
    "userId" TEXT,
    "placedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyWallPixel_pkey" PRIMARY KEY ("groupId","x","y")
);

-- CreateTable
CREATE TABLE "StudyWallMember" (
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "placed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StudyWallMember_pkey" PRIMARY KEY ("groupId","userId")
);

-- CreateIndex
CREATE INDEX "StudyRuinCart_userId_idx" ON "StudyRuinCart"("userId");

-- CreateIndex
CREATE INDEX "StudyWallPixel_groupId_placedAt_idx" ON "StudyWallPixel"("groupId", "placedAt");

-- CreateIndex
CREATE INDEX "StudyWallPixel_userId_idx" ON "StudyWallPixel"("userId");

-- CreateIndex
CREATE INDEX "StudyWallMember_userId_idx" ON "StudyWallMember"("userId");

-- AddForeignKey
ALTER TABLE "StudyRuinCart" ADD CONSTRAINT "StudyRuinCart_buildId_fkey" FOREIGN KEY ("buildId") REFERENCES "StudyBuild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyRuinCart" ADD CONSTRAINT "StudyRuinCart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyWallPixel" ADD CONSTRAINT "StudyWallPixel_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyWallMember" ADD CONSTRAINT "StudyWallMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

