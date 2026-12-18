-- Gebouwen maal 4/3 (18 december 2026): elk gebouw onthoudt hoeveel minuten het duurde toen
-- het begon. Een bestaande rij blijft leeg en houdt zo de oude duur, zodat een timer die loopt
-- tijdens de deploy of een oud gebouw dat je aanpast niet achteraf een ruïne wordt.

-- AlterTable
ALTER TABLE "StudyBuild" ADD COLUMN "minutes" INTEGER;
