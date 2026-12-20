-- Beslissen per flesserke-lijn (M26, meeting december 2026): vinkje, weigeren
-- en een ander aantal per lijn, tussentijds bewaard, en één knop Bevestigen.
-- Dezelfde drie kolommen als een materiaallijn (M3 en M5):
-- `lineStatus`, `adminNote` en `requestedQuantity`.
--
-- Wat bestaande lijnen krijgen, zoals de materiaallijnen in
-- 20260822200000_uitleen_line_decision en 20261219140000_uitleen_requested_quantity:
--
-- - `lineStatus` volgt de aanvraag. Tot nu werd een flesserke-aanvraag in haar
--   geheel goedgekeurd of afgewezen, dus elke lijn van een goedgekeurde,
--   afgehaalde of teruggebrachte aanvraag was toegekend zoals gevraagd
--   (APPROVED), en elke lijn van een afgewezen aanvraag niet (REJECTED). Een
--   open of geannuleerde aanvraag is nooit beslist en blijft REQUESTED.
--   Voorraad en verbruik tellen daardoor exact zoals voordien: enkel een
--   REJECTED lijn telt niet mee, en een afgewezen aanvraag hield al niets vast.
--   Wordt een oude afgewezen aanvraag teruggedraaid, dan zet
--   `reopenReservationAction` haar lijnen terug op REQUESTED: ze houdt dan
--   weer alles vast wat ze vroeg, zoals voordien.
-- - `requestedQuantity` blijft `NULL`, en dat betekent "gelijk aan
--   `quantity`". Niemand paste ooit een flesserke-aantal per lijn aan, maar een
--   teambewerking van de hele aanvraag overschreef het aantal; wat er toen los
--   daarvan gevraagd werd, weten we niet meer. Geen backfill.
-- - `adminNote` blijft leeg: er bestond geen nota per flesserke-lijn.

-- AlterTable
ALTER TABLE "UitleenFlesserkeLine" ADD COLUMN "requestedQuantity" INTEGER,
ADD COLUMN "lineStatus" "UitleenLineStatus" NOT NULL DEFAULT 'REQUESTED',
ADD COLUMN "adminNote" TEXT;

UPDATE "UitleenFlesserkeLine" AS l
SET "lineStatus" = 'APPROVED'
FROM "UitleenReservation" AS r
WHERE r."id" = l."reservationId"
  AND r."status" IN ('APPROVED', 'PICKED_UP', 'RETURNED');

UPDATE "UitleenFlesserkeLine" AS l
SET "lineStatus" = 'REJECTED'
FROM "UitleenReservation" AS r
WHERE r."id" = l."reservationId"
  AND r."status" = 'REJECTED';
