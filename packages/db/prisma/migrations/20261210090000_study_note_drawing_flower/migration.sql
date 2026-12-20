-- Op bezoek: een tekening die je zelf maakt, en een keuze uit zestien bloemen. Enkel twee
-- kolommen die leeg mogen zijn; wat er al lag, blijft de bloem en het muurtje van vroeger.

-- AlterTable
ALTER TABLE "StudyNote" ADD COLUMN "drawing" TEXT,
ADD COLUMN "flower" INTEGER;
