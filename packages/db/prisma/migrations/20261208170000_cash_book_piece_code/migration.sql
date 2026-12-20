-- Het kasboek van Beheer krijgt een stuknummer (STUK) en een boekhoudcode
-- (CODERING), de kolommen van het kasboek dat Beheer per kwartaal naar de
-- boekhouders stuurt (Dopl WEBSITE-98).
--
-- Bestaande regels, zoals gevraagd en beslist in december 2026:
-- - stuknummer: per werkingsjaar een volgnummer op datum, en op dezelfde dag in
--   de volgorde van ingeven. Zo nummerde Beheer ook in het rekenblad. Een
--   nieuwe regel krijgt daarna het volgende nummer van haar jaar, uit een
--   teller per jaar die nooit daalt (`CashBookPieceCounter`), zodat een
--   verwijderde regel haar nummer niet teruggeeft. De teller begint per jaar
--   bij het hoogste nummer van hierboven.
-- - boekhoudcode: NULL. Welke code een oude regel had, staat nergens; Beheer
--   vult ze in door de regel aan te passen, en tot dan is de CODERING leeg.

ALTER TABLE "CashBookEntry" ADD COLUMN "pieceNumber" INTEGER;
ALTER TABLE "CashBookEntry" ADD COLUMN "accountingCodeId" TEXT;

UPDATE "CashBookEntry" AS entry
SET "pieceNumber" = numbered.rn
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "workingYear" ORDER BY "date", "createdAt", "id") AS rn
  FROM "CashBookEntry"
) AS numbered
WHERE entry."id" = numbered."id";

ALTER TABLE "CashBookEntry" ALTER COLUMN "pieceNumber" SET NOT NULL;

CREATE UNIQUE INDEX "CashBookEntry_workingYear_pieceNumber_key" ON "CashBookEntry"("workingYear", "pieceNumber");
CREATE INDEX "CashBookEntry_accountingCodeId_idx" ON "CashBookEntry"("accountingCodeId");

ALTER TABLE "CashBookEntry" ADD CONSTRAINT "CashBookEntry_accountingCodeId_fkey" FOREIGN KEY ("accountingCodeId") REFERENCES "AccountingCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "CashBookPieceCounter" (
    "workingYear" INTEGER NOT NULL,
    "lastPiece" INTEGER NOT NULL,

    CONSTRAINT "CashBookPieceCounter_pkey" PRIMARY KEY ("workingYear")
);

INSERT INTO "CashBookPieceCounter" ("workingYear", "lastPiece")
SELECT "workingYear", MAX("pieceNumber") FROM "CashBookEntry" GROUP BY "workingYear";
