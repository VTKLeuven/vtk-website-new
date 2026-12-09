-- Het kasboek van Beheer telt voortaan per boekjaar: van 1 augustus tot 31
-- juli, met juli elk jaar als eigen periode (Dopl WEBSITE-98, december 2026).
-- Tot nu telde het per werkingsjaar (15 juli), zodat het STUK op 15 juli
-- opnieuw bij 1 begon, midden in het tabblad Juli van één rekenblad. Heel juli
-- hoort bij het boekjaar dat de augustus ervoor begon: "Kasboek 25-26" van
-- Beheer heeft regels van 13 en 18 juli 2026 op zijn tabblad Juli. Zie
-- `lib/bookYear.ts` en docs/design-decisions.md, "Het boekjaar van Beheer".
--
-- - `workingYear` heet nu `bookYear` en wordt opnieuw afgeleid uit de datum:
--   augustus tot december is dat jaar, januari tot juli het jaar ervoor.
-- - Het STUK wordt per boekjaar opnieuw genummerd, op datum en op dezelfde dag
--   in de volgorde van ingeven, zoals in 20261208170000_cash_book_piece_code.
-- - De teller per jaar (`CashBookPieceCounter`) begint opnieuw bij het hoogste
--   nummer van hierboven. Een eerste stuknummer dat iemand op dev bij
--   Instellingen zette, valt daarmee weg: zet het daar opnieuw.
--
-- Hernummeren mag hier, en nergens later. Geen enkel STUK ging al naar de
-- boekhouders: productie draaide geen van beide migraties nog, en op dev staan
-- enkel proefregels. Vanaf nu staat een nummer op papier en verandert het niet
-- meer; een volgende wijziging aan het jaar raakt de bestaande nummers niet.

ALTER TABLE "CashBookEntry" RENAME COLUMN "workingYear" TO "bookYear";
ALTER INDEX "CashBookEntry_workingYear_date_idx" RENAME TO "CashBookEntry_bookYear_date_idx";
DROP INDEX "CashBookEntry_workingYear_pieceNumber_key";

UPDATE "CashBookEntry"
SET "bookYear" = CASE
  WHEN EXTRACT(MONTH FROM "date") >= 8 THEN EXTRACT(YEAR FROM "date")::INTEGER
  ELSE EXTRACT(YEAR FROM "date")::INTEGER - 1
END;

UPDATE "CashBookEntry" AS entry
SET "pieceNumber" = numbered.rn
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "bookYear" ORDER BY "date", "createdAt", "id") AS rn
  FROM "CashBookEntry"
) AS numbered
WHERE entry."id" = numbered."id";

CREATE UNIQUE INDEX "CashBookEntry_bookYear_pieceNumber_key" ON "CashBookEntry"("bookYear", "pieceNumber");

ALTER TABLE "CashBookPieceCounter" RENAME COLUMN "workingYear" TO "bookYear";

DELETE FROM "CashBookPieceCounter";

INSERT INTO "CashBookPieceCounter" ("bookYear", "lastPiece")
SELECT "bookYear", MAX("pieceNumber") FROM "CashBookEntry" GROUP BY "bookYear";
