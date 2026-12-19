-- Een bijrijder kiezen uit de leden van de post (M25, meeting december 2026).
--
-- `UitleenTransportHelper.userId`: het lid dat meerijdt, wanneer het uit de
-- lijst van de post gekozen werd. `name` en `phone` worden dan ook ingevuld, zoals
-- ze waren bij het kiezen, dus alles wat de bijrijders leest (de planning, de
-- mails, de agendafeed) werkt ongewijzigd.
--
-- Wat bestaande bijrijders krijgen: `NULL`. Ze zijn vrije tekst ("Jan", "twee
-- helpers van onze werkgroep") en niet aan een lid te koppelen; op naam koppelen
-- zou bij een naamgenoot het verkeerde lid geven. Ze tonen precies zoals voordien.
-- Geen backfill. Een bijrijder die met de hand ingetikt wordt ("Iemand anders"),
-- krijgt ook `NULL`.
--
-- `ON DELETE SET NULL`: verdwijnt het account, dan blijft de bijrijder met zijn
-- naam op de rit staan, zoals een ingetikte.
ALTER TABLE "UitleenTransportHelper" ADD COLUMN "userId" TEXT;

CREATE INDEX "UitleenTransportHelper_userId_idx" ON "UitleenTransportHelper"("userId");

ALTER TABLE "UitleenTransportHelper"
  ADD CONSTRAINT "UitleenTransportHelper_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
