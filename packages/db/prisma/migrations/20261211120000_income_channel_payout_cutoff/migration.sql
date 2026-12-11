-- Het sluitingsuur van een Payconiq-kanaal (Dopl WEBSITE-105), in minuten na
-- 00:00 UTC. Een bestaand kanaal houdt NULL: dat is de standaard van Payconiq
-- (00:00 UTC), en die klopt voor elke sticker (nagekeken op de afschriften van
-- augustus en september 2026). Enkel een webshop met een ander uur vult Beheer
-- in. Het verandert geen transactie, code of maand: het dient enkel om een
-- regel van Payconiq op een afschrift te koppelen.
ALTER TABLE "IncomeChannel" ADD COLUMN "payoutCutoffMinutes" INTEGER;
