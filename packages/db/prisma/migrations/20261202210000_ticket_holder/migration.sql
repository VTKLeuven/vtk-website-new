-- Een ticket overdragen naar een ander account (lib/ticketing/transfer.ts).
--
-- Bestaande tickets: de kolom blijft leeg, en leeg betekent "de koper heeft
-- het". Elk ticket van voor deze migratie blijft dus precies waar het stond,
-- in het account van wie het kocht. Er is niets te backfillen: een overdracht
-- bestond niet, dus elk bestaand ticket is nog bij zijn koper.
--
-- Wordt het account van de houder gewist, dan valt de kolom terug op leeg en
-- staat het ticket weer bij de koper.

ALTER TABLE "Ticket" ADD COLUMN "holderUserId" TEXT;

CREATE INDEX "Ticket_holderUserId_idx" ON "Ticket"("holderUserId");

ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_holderUserId_fkey" FOREIGN KEY ("holderUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
