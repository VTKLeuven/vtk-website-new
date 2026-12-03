-- Kiesploegaccounts zonder Gmail en zonder kiesploegadres. Zie
-- docs/design-decisions.md, "Kiesploegaccounts zonder Gmail".
--
-- Bestaande ploegen: `orgUnitPath` blijft leeg, dus ze werken verder zoals ze
-- werkten (de beperkte OU uit de config) tot iemand er een OU invult. Dan pas
-- verhuist de sync haar leden zonder post naar die OU. `teamTemplate` krijgt de
-- default "{code}"; dat adres bestaat pas wanneer iemand op "Standaardlijsten
-- aanmaken" klikt.

ALTER TYPE "GoogleAccountState" ADD VALUE 'NO_GMAIL';

ALTER TABLE "Kiesploeg" ADD COLUMN "teamTemplate" TEXT NOT NULL DEFAULT '{code}';
ALTER TABLE "Kiesploeg" ADD COLUMN "orgUnitPath" TEXT;
