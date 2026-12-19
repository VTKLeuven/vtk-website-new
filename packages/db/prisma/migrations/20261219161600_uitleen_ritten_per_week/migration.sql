-- Hoeveel ritten een chauffeur wil rijden (M17 en M20, meeting december 2026).
--
-- `UitleenDriver.tripsPerWeekWanted`: het gewone aantal per week.
-- `UitleenDriverAvailabilityNote.tripsWanted`: een week die anders is.
--
-- Wat bestaande rijen krijgen: `NULL`, en dat betekent "niet ingevuld". Geen
-- chauffeur heeft het ooit opgegeven, dus er is geen waarde om te reconstrueren,
-- en een standaardgetal zou het team doen denken dat iemand "3" koos. Het
-- scherm toont bij `NULL` niets. Geen backfill.
--
-- Een voorkeur en geen limiet: de planning zet wie zijn aantal bereikt heeft
-- lager in de lijst, maar het team kan er altijd boven gaan.
ALTER TABLE "UitleenDriver" ADD COLUMN "tripsPerWeekWanted" INTEGER;
ALTER TABLE "UitleenDriverAvailabilityNote" ADD COLUMN "tripsWanted" INTEGER;
