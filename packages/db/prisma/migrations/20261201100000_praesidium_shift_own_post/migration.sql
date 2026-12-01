-- Een shift op /shift die een praesidiumlid bij de eigen post opnam (Fakbar op
-- een Fakbarshift), krijgt in het shiftenoverzicht een rood bolletje tot de
-- vice ze goedkeurt. Bestaande inschrijvingen krijgen geen rij: ook die van
-- voor vandaag zijn nooit nagekeken, dus ze staan voortaan als "na te kijken".

-- CreateTable
CREATE TABLE "PraesidiumShiftOwnPostApproval" (
    "shiftId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "approvedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PraesidiumShiftOwnPostApproval_pkey" PRIMARY KEY ("shiftId","userId")
);

-- AddForeignKey
ALTER TABLE "PraesidiumShiftOwnPostApproval" ADD CONSTRAINT "PraesidiumShiftOwnPostApproval_shiftId_userId_fkey" FOREIGN KEY ("shiftId", "userId") REFERENCES "ShiftParticipant"("shiftId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PraesidiumShiftOwnPostApproval" ADD CONSTRAINT "PraesidiumShiftOwnPostApproval_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
