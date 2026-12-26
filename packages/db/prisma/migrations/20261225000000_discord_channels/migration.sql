-- AlterTable
ALTER TABLE "User" ADD COLUMN     "discordChosenChannels" TEXT[] DEFAULT ARRAY[]::TEXT[];
