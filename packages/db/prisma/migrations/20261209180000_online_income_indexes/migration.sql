-- Indexen voor /admin/inkomsten: uitbetalingen, sortering in Transacties,
-- filtering op kanaal/periode/code en het tellen en groeperen van Na te kijken.

-- CreateIndex
CREATE INDEX "IncomeTransaction_periodMonth_occurredAt_idx" ON "IncomeTransaction"("periodMonth", "occurredAt" DESC);

-- CreateIndex
CREATE INDEX "IncomeTransaction_occurredAt_id_idx" ON "IncomeTransaction"("occurredAt" DESC, "id");

-- CreateIndex
CREATE INDEX "IncomeTransaction_payoutReference_idx" ON "IncomeTransaction"("payoutReference");

-- CreateIndex
CREATE INDEX "IncomeTransaction_accountingCode_idx" ON "IncomeTransaction"("accountingCode");

-- CreateIndex
CREATE INDEX "IncomeTransaction_channelId_occurredAt_idx" ON "IncomeTransaction"("channelId", "occurredAt");

-- CreateIndex
CREATE INDEX "IncomeTransaction_channelId_periodMonth_idx" ON "IncomeTransaction"("channelId", "periodMonth");

-- CreateIndex
CREATE INDEX "IncomeTransaction_rule_excluded_kind_idx" ON "IncomeTransaction"("rule", "excluded", "kind");
