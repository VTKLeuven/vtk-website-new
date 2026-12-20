import "server-only";

import type { CashBookEntry, Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";
import { pieceNumberStep, type CashBookKind } from "./cashBook";

/**
 * Een eigen regel van het kasboek bewaren, met haar stuknummer (STUK) als ze
 * een upload heeft (een factuur of bewijs; `pieceNumberStep`).
 *
 * Het nummer komt uit een teller per boekjaar (augustus tot juli,
 * `lib/bookYear.ts`) die nooit daalt
 * (`CashBookPieceCounter`), opgehoogd in dezelfde transactie als de regel. Het
 * hoogste nummer dat er nog staat plus één zou na het verwijderen van de
 * laatste regel hetzelfde nummer opnieuw uitgeven, terwijl het eerste al op een
 * kwartaal bij de boekhouders kan staan. Zo krijgen twee regels die tegelijk
 * opgeslagen worden ook elk hun eigen nummer: de tweede wacht op de rij van de
 * teller tot de eerste klaar is. Mislukt het bewaren, dan rolt de teller mee
 * terug en blijft er geen gat.
 */

type Tx = Prisma.TransactionClient;

/** Het volgende stuknummer van een boekjaar. Enkel binnen een transactie. */
export async function claimPieceNumber(tx: Tx, bookYear: number): Promise<number> {
  const rows = await tx.$queryRaw<{ lastPiece: number }[]>`
    INSERT INTO "CashBookPieceCounter" ("bookYear", "lastPiece")
    VALUES (${bookYear}, 1)
    ON CONFLICT ("bookYear") DO UPDATE SET "lastPiece" = "CashBookPieceCounter"."lastPiece" + 1
    RETURNING "lastPiece"`;
  return rows[0].lastPiece;
}

/**
 * Zet de teller van een boekjaar zo dat de volgende nieuwe regel
 * `firstPiece` krijgt: het eerste stuknummer uit de instellingen, wanneer het
 * kasboek van de site midden in een jaar begint en het oude rekenblad al
 * nummers uitgaf. Enkel hoger, nooit lager. Geeft `false` als de teller al
 * voorbij dat nummer stond: dan veranderde er niets, en de beller zegt dat.
 */
export async function raisePieceCounter(tx: Tx, bookYear: number, firstPiece: number): Promise<boolean> {
  const rows = await tx.$queryRaw<{ lastPiece: number }[]>`
    INSERT INTO "CashBookPieceCounter" ("bookYear", "lastPiece")
    VALUES (${bookYear}, ${firstPiece - 1})
    ON CONFLICT ("bookYear") DO UPDATE
      SET "lastPiece" = GREATEST("CashBookPieceCounter"."lastPiece", EXCLUDED."lastPiece")
    RETURNING "lastPiece"`;
  return rows[0].lastPiece === firstPiece - 1;
}

/** Het nummer dat de volgende nieuwe regel van dat boekjaar krijgt. */
export async function nextPieceNumber(bookYear: number): Promise<number> {
  const counter = await prisma.cashBookPieceCounter.findUnique({ where: { bookYear } });
  return (counter?.lastPiece ?? 0) + 1;
}

export type CashBookEntryFields = {
  kind: CashBookKind;
  date: Date;
  bookYear: number;
  amountCents: number;
  description: string;
  note: string | null;
  accountingCodeId: string | null;
  invoiceKey?: string;
  invoiceName?: string;
  invoiceMime?: string;
  invoiceSize?: number;
};

/**
 * Bewaart een nieuwe regel (`id` null) of past er een aan. Een bestaande regel
 * wordt in de transactie zelf gelezen, met een lock op de rij: een regel die
 * intussen verwijderd werd, geeft `null` (de beller meldt NOT_FOUND), en twee
 * aanpassingen die dezelfde regel tegelijk naar een ander boekjaar
 * verhuizen, gebruiken samen één nieuw nummer, niet twee. `before` is de regel
 * zoals ze onder die lock was, voor het adminlogboek en de oude factuur.
 */
export async function writeCashBookEntry(input: {
  id: string | null;
  data: CashBookEntryFields;
  createdById: string | null;
}): Promise<{ before: CashBookEntry | null; saved: { id: string; pieceNumber: number | null; bookYear: number } } | null> {
  const { id, data, createdById } = input;
  const select = { id: true, pieceNumber: true, bookYear: true } as const;
  return prisma.$transaction(async (tx) => {
    if (!id) {
      const step = pieceNumberStep({ hasUpload: Boolean(data.invoiceKey), bookYear: data.bookYear, before: null });
      const pieceNumber = step === "claim" ? await claimPieceNumber(tx, data.bookYear) : null;
      const saved = await tx.cashBookEntry.create({ data: { ...data, pieceNumber, createdById }, select });
      return { before: null, saved };
    }
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "CashBookEntry" WHERE "id" = ${id} FOR UPDATE`;
    if (locked.length === 0) return null;
    const before = await tx.cashBookEntry.findUniqueOrThrow({ where: { id } });
    // Het nummer ligt vast zolang de regel in haar boekjaar blijft; een regel
    // die haar eerste upload krijgt of van boekjaar verandert, krijgt het
    // volgende. Een upload gaat nooit weg: zonder nieuwe blijft de oude hangen.
    const step = pieceNumberStep({
      hasUpload: Boolean(data.invoiceKey ?? before.invoiceKey),
      bookYear: data.bookYear,
      before,
    });
    const pieceNumber =
      step === "keep" ? before.pieceNumber : step === "claim" ? await claimPieceNumber(tx, data.bookYear) : null;
    const saved = await tx.cashBookEntry.update({ where: { id }, data: { ...data, pieceNumber }, select });
    return { before, saved };
  });
}
