-- Payconiq: de dag van Payconiq en de Bulk ID uit de mededeling van een
-- bankregel ("20260917-PA...-NONE-PQ-BULKRECON-..."). Daarop koppelt een
-- regel zonder payoutId in de export, ook als de overschrijving later komt of
-- drie gelijke bedragen van een weekend op dezelfde maandag staan.
--
-- Wat er al opgeladen is, blijft NULL: de mededeling zelf bewaart de site niet,
-- dus de dag is niet terug te rekenen. Zo'n regel koppelt zoals voorheen op de
-- verwachte bankdag, en krijgt de dag zodra hetzelfde afschrift opnieuw
-- opgeladen wordt (`importBankStatement` vult hem dan in).
ALTER TABLE "IncomeBankLine" ADD COLUMN "payoutDay" DATE;
ALTER TABLE "IncomeBankLine" ADD COLUMN "bulkId" TEXT;
