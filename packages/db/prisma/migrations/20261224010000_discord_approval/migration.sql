-- CreateTable
CREATE TABLE "DiscordApproval" (
    "discordId" TEXT NOT NULL,
    "moderatorName" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscordApproval_pkey" PRIMARY KEY ("discordId")
);
