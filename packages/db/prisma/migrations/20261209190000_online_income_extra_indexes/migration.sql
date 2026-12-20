-- Extra indexen voor Mollie-volledigheid, bankafschriften en uitbetalingen.

-- CreateIndex
CREATE INDEX "IncomeTransaction_source_payoutReference_idx" ON "IncomeTransaction"("source", "payoutReference");

-- CreateIndex
CREATE INDEX "IncomeTransaction_source_providerId_idx" ON "IncomeTransaction"("source", "providerId");

-- CreateIndex
CREATE INDEX "IncomeBankLine_bookedOn_idx" ON "IncomeBankLine"("bookedOn");

-- CreateIndex
CREATE INDEX "IncomePayout_paidOn_idx" ON "IncomePayout"("paidOn");

-- CreateIndex
CREATE INDEX "IncomePayout_reference_idx" ON "IncomePayout"("reference");
