-- Meldingen per teamlid (M21, meeting december 2026).
--
-- Twee nieuwe tabellen en drie enums; niets aan een bestaande tabel.
--
-- `UitleenNotifyPreference`: wat een teamlid zelf wil horen, per soort
-- (materiaal, flesserke, transport) en per gebeurtenis (nieuw, gewijzigd,
-- geannuleerd). Nul rijen: tot iemand iets instelt, krijgt iedereen precies wat
-- de adreslijsten op /beheer/instellingen nu sturen.
--
-- `UitleenTeamNotice`: de wachtrij van die persoonlijke meldingen. Nul rijen:
-- gebeurtenissen van voor deze migratie worden niet alsnog persoonlijk gemeld.
-- De wachtrij van de adreslijsten (`teamNotifiedAt`) blijft wat ze was.

-- CreateEnum
CREATE TYPE "UitleenNotifyKind" AS ENUM ('materiaal', 'flesserke', 'transport');

-- CreateEnum
CREATE TYPE "UitleenNotifyEvent" AS ENUM ('NEW', 'CHANGED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "UitleenNotifyTiming" AS ENUM ('IMMEDIATE', 'HOURLY', 'NEVER');

-- CreateTable
CREATE TABLE "UitleenNotifyPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "UitleenNotifyKind" NOT NULL,
    "event" "UitleenNotifyEvent" NOT NULL,
    "timing" "UitleenNotifyTiming" NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UitleenNotifyPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UitleenTeamNotice" (
    "id" TEXT NOT NULL,
    "kind" "UitleenNotifyKind" NOT NULL,
    "event" "UitleenNotifyEvent" NOT NULL,
    "requestId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "instantAt" TIMESTAMP(3),
    "digestAt" TIMESTAMP(3),

    CONSTRAINT "UitleenTeamNotice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UitleenNotifyPreference_kind_idx" ON "UitleenNotifyPreference"("kind");

-- CreateIndex
CREATE UNIQUE INDEX "UitleenNotifyPreference_userId_kind_event_key" ON "UitleenNotifyPreference"("userId", "kind", "event");

-- CreateIndex
CREATE INDEX "UitleenTeamNotice_kind_digestAt_idx" ON "UitleenTeamNotice"("kind", "digestAt");

-- CreateIndex
CREATE INDEX "UitleenTeamNotice_kind_instantAt_idx" ON "UitleenTeamNotice"("kind", "instantAt");

-- CreateIndex
CREATE INDEX "UitleenTeamNotice_requesterId_createdAt_idx" ON "UitleenTeamNotice"("requesterId", "createdAt");

-- CreateIndex
CREATE INDEX "UitleenTeamNotice_requestKey_idx" ON "UitleenTeamNotice"("requestKey");

-- AddForeignKey
ALTER TABLE "UitleenNotifyPreference" ADD CONSTRAINT "UitleenNotifyPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
