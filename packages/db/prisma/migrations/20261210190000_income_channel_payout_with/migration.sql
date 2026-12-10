-- Dopl WEBSITE-103: Beheer zegt in Instellingen welke SumUp-kanalen SumUp in
-- één overschrijving uitbetaalt (de twee accounts van Theokot). Een bestaand
-- kanaal krijgt NULL: een eigen uitbetaling, zoals de site tot nu rekende. Er
-- verandert dus niets tot Beheer een kanaal koppelt.

-- AlterTable
ALTER TABLE "IncomeChannel" ADD COLUMN     "payoutWithId" TEXT;

-- AddForeignKey
ALTER TABLE "IncomeChannel" ADD CONSTRAINT "IncomeChannel_payoutWithId_fkey" FOREIGN KEY ("payoutWithId") REFERENCES "IncomeChannel"("id") ON DELETE SET NULL ON UPDATE CASCADE;
