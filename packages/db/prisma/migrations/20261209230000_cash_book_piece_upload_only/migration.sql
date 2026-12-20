-- Enkel een regel van het kasboek met een upload (een factuur of een bewijs)
-- krijgt nog een stuknummer (STUK), zo vroeg Beheer het in december 2026 (Dopl
-- WEBSITE-101): het STUK is het nummer dat Beheer op het papier schrijft, en
-- een afhaling of storting heeft geen papier. Zie `pieceNumberStep` in
-- `lib/kassas/cashBook.ts` en docs/design-decisions.md, "Kassa's in het
-- kasboek".
--
-- - `pieceNumber` mag NULL zijn. Een regel zonder upload verliest haar nummer.
-- - De regels met een upload worden per boekjaar opnieuw genummerd, op datum en
--   op dezelfde dag in de volgorde van ingeven, zoals in
--   20261209220000_cash_book_book_year, zodat er geen gaten staan waar een
--   storting stond.
-- - De teller per boekjaar (`CashBookPieceCounter`) begint opnieuw bij het
--   hoogste nummer dat overblijft. Een eerste stuknummer dat bij Instellingen
--   gezet werd, valt weg: zet het daar opnieuw.
--
-- Hernummeren mocht hier nog: productie draaide enkel de eerste migratie
-- (20261208170000_cash_book_piece_code, 9 december 2026), en geen enkel STUK
-- ging al naar de boekhouders of op een papier (navraag bij Beheer, 9 december
-- 2026). Vanaf nu staat een nummer op papier en verandert het niet meer.
--
-- De unieke index gaat even weg: hernummeren schuift nummers naar beneden, en
-- Postgres toetst een unieke index rij per rij, dus een regel kan tijdelijk op
-- het nummer van een andere landen. NULL telt in een unieke index niet mee, dus
-- regels zonder nummer botsen nooit.

ALTER TABLE "CashBookEntry" ALTER COLUMN "pieceNumber" DROP NOT NULL;

DROP INDEX "CashBookEntry_bookYear_pieceNumber_key";

UPDATE "CashBookEntry" SET "pieceNumber" = NULL WHERE "invoiceKey" IS NULL;

UPDATE "CashBookEntry" AS entry
SET "pieceNumber" = numbered.rn
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "bookYear" ORDER BY "date", "createdAt", "id") AS rn
  FROM "CashBookEntry"
  WHERE "invoiceKey" IS NOT NULL
) AS numbered
WHERE entry."id" = numbered."id";

CREATE UNIQUE INDEX "CashBookEntry_bookYear_pieceNumber_key" ON "CashBookEntry"("bookYear", "pieceNumber");

DELETE FROM "CashBookPieceCounter";

INSERT INTO "CashBookPieceCounter" ("bookYear", "lastPiece")
SELECT "bookYear", MAX("pieceNumber") FROM "CashBookEntry"
WHERE "pieceNumber" IS NOT NULL
GROUP BY "bookYear";
