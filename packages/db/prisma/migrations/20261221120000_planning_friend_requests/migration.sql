-- Vriendschapsverzoeken: een lid zoekt een ander op naam en vraagt om vrienden te
-- worden; pas na aanvaarden wordt het een vriendschap. Nieuwe tabel, geen backfill.

CREATE TABLE "PlanningFriendRequest" (
    "id" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "declinedAt" TIMESTAMPTZ(3),

    CONSTRAINT "PlanningFriendRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlanningFriendRequest_fromId_toId_key" ON "PlanningFriendRequest"("fromId", "toId");
CREATE INDEX "PlanningFriendRequest_toId_idx" ON "PlanningFriendRequest"("toId");

ALTER TABLE "PlanningFriendRequest" ADD CONSTRAINT "PlanningFriendRequest_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlanningFriendRequest" ADD CONSTRAINT "PlanningFriendRequest_toId_fkey" FOREIGN KEY ("toId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
