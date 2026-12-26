-- CreateEnum
CREATE TYPE "DiscordBanSource" AS ENUM ('ADMIN', 'DISCORD');

-- CreateEnum
CREATE TYPE "DiscordBotTaskKind" AS ENUM ('SYNC_ROLES', 'KICK', 'UNBAN');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "discordApprovedById" TEXT,
ADD COLUMN     "discordChosenRoles" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "discordVerifiedAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "DiscordBan" (
    "id" TEXT NOT NULL,
    "discordId" TEXT,
    "discordUsername" TEXT,
    "userId" TEXT,
    "personKey" TEXT,
    "reason" TEXT NOT NULL,
    "source" "DiscordBanSource" NOT NULL,
    "moderatorName" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMPTZ(3),
    "liftedAt" TIMESTAMPTZ(3),
    "liftedById" TEXT,

    CONSTRAINT "DiscordBan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscordBotTask" (
    "id" TEXT NOT NULL,
    "kind" "DiscordBotTaskKind" NOT NULL,
    "discordId" TEXT NOT NULL,
    "payload" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leasedAt" TIMESTAMPTZ(3),
    "doneAt" TIMESTAMPTZ(3),

    CONSTRAINT "DiscordBotTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DiscordBan_discordId_idx" ON "DiscordBan"("discordId");

-- CreateIndex
CREATE INDEX "DiscordBan_userId_idx" ON "DiscordBan"("userId");

-- CreateIndex
CREATE INDEX "DiscordBan_personKey_idx" ON "DiscordBan"("personKey");

-- CreateIndex
CREATE INDEX "DiscordBotTask_doneAt_createdAt_idx" ON "DiscordBotTask"("doneAt", "createdAt");

-- CreateIndex
CREATE INDEX "DiscordBotTask_discordId_idx" ON "DiscordBotTask"("discordId");

