-- Vrienden in de app: wie wiens lessenrooster ziet, en de lessen van een vriend
-- die een lid in zijn eigen planning zette.

CREATE TABLE "PlanningFriendship" (
    "id" TEXT NOT NULL,
    "userAId" TEXT NOT NULL,
    "userBId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanningFriendship_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlanningFriendLesson" (
    "id" TEXT NOT NULL,
    "friendshipId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "weekly" BOOLEAN NOT NULL DEFAULT false,
    "course" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "start" TEXT NOT NULL,
    "location" TEXT,
    "skipped" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "snapshot" JSONB NOT NULL,
    "refreshedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanningFriendLesson_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlanningFriendship_userAId_userBId_key" ON "PlanningFriendship"("userAId", "userBId");
CREATE INDEX "PlanningFriendship_userBId_idx" ON "PlanningFriendship"("userBId");
CREATE INDEX "PlanningFriendLesson_userId_idx" ON "PlanningFriendLesson"("userId");
CREATE INDEX "PlanningFriendLesson_friendshipId_idx" ON "PlanningFriendLesson"("friendshipId");

ALTER TABLE "PlanningFriendship" ADD CONSTRAINT "PlanningFriendship_userAId_fkey" FOREIGN KEY ("userAId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlanningFriendship" ADD CONSTRAINT "PlanningFriendship_userBId_fkey" FOREIGN KEY ("userBId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlanningFriendLesson" ADD CONSTRAINT "PlanningFriendLesson_friendshipId_fkey" FOREIGN KEY ("friendshipId") REFERENCES "PlanningFriendship"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlanningFriendLesson" ADD CONSTRAINT "PlanningFriendLesson_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
