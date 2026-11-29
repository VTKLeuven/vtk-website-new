-- Het pushbericht "de ticketverkoop is gestart" voor wie een ster zette bij
-- het gekoppelde evenement. De kolom is de claim, zoals bij de andere
-- pushberichten: bestaande events krijgen NULL, maar een verkoopstart die al
-- langer dan twee uur voorbij is, stuurt niets meer (zie notifications.ts).
ALTER TABLE "TicketEvent" ADD COLUMN "salesStartPushedAt" TIMESTAMPTZ(3);
