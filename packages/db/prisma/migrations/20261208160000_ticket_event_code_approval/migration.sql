-- Beheer keurt de boekhoudcode van een ticketverkoop goed in
-- /admin/inkomsten/ticketverkopen (Dopl WEBSITE-96). Goedgekeurd is: de
-- goedgekeurde code is de huidige `accountingCodeId`.
--
-- Bestaande verkopen: niet goedgekeurd. Dat is de keuze van Beheer (december
-- 2026): de hele historiek met een code staat dus bij "Na te kijken", ook wat
-- al voorbij of gearchiveerd is. Daarom geen UPDATE; de drie kolommen blijven
-- NULL tot Beheer een verkoop goedkeurt.

-- AlterTable
ALTER TABLE "TicketEvent" ADD COLUMN     "accountingCodeApprovedAt" TIMESTAMPTZ(3),
ADD COLUMN     "accountingCodeApprovedById" TEXT,
ADD COLUMN     "accountingCodeApprovedId" TEXT;

-- AddForeignKey
ALTER TABLE "TicketEvent" ADD CONSTRAINT "TicketEvent_accountingCodeApprovedId_fkey" FOREIGN KEY ("accountingCodeApprovedId") REFERENCES "AccountingCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketEvent" ADD CONSTRAINT "TicketEvent_accountingCodeApprovedById_fkey" FOREIGN KEY ("accountingCodeApprovedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
