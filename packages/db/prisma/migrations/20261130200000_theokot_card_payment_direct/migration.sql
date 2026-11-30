-- Een los bedrag op de Solo en een bijbestelling bij een bestelling: het
-- aanraakscherm van de Solo werkt niet, dus de balie is zijn toetsenbord. Zie
-- docs/design-decisions.md, "Afhaalbalie: betalen met SumUp".
--
-- Bestaande rijen: elke kaartbetaling tot nu hoorde bij een bestelling en had
-- geen bijbestelling, dus `extraCents` 0 en `note` NULL kloppen voor allemaal;
-- `orderId` blijft bij hen gewoon ingevuld.

-- AlterTable
ALTER TABLE "TheokotCardPayment" ADD COLUMN     "extraCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "note" TEXT,
ALTER COLUMN "orderId" DROP NOT NULL;
