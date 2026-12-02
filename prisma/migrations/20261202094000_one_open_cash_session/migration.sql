-- A cashier may have only one active cash session.
CREATE UNIQUE INDEX IF NOT EXISTS "CashSession_one_open_per_cashier"
ON "CashSession" ("cashierId") WHERE "closedAt" IS NULL;
