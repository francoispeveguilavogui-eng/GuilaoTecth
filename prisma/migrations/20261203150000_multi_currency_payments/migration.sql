-- Multi-currency payment support. All catalogue prices and accounting totals remain in the base currency (GNF).
CREATE TABLE "CurrencyConfig" (
  "code" VARCHAR(3) NOT NULL,
  "label" VARCHAR(60) NOT NULL,
  "symbol" VARCHAR(12) NOT NULL,
  "digits" INTEGER NOT NULL DEFAULT 0,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "rateToBase" DECIMAL(20,8) NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CurrencyConfig_pkey" PRIMARY KEY ("code")
);

INSERT INTO "CurrencyConfig" ("code","label","symbol","digits","enabled","rateToBase","updatedAt") VALUES
('GNF','Franc guinéen','FG',0,true,1,NOW()),
('USD','Dollar américain','$',2,false,9000,NOW()),
('EUR','Euro','€',2,false,9800,NOW()),
('XOF','Franc CFA BCEAO','CFA',0,false,15,NOW()),
('XAF','Franc CFA BEAC','FCFA',0,false,15,NOW());

ALTER TABLE "Sale"
  ADD COLUMN "paymentCurrencyCode" VARCHAR(3) NOT NULL DEFAULT 'GNF',
  ADD COLUMN "exchangeRateToBase" DECIMAL(20,8) NOT NULL DEFAULT 1,
  ADD COLUMN "paidAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

UPDATE "Sale" SET "paidAmount" = "total", "paymentCurrencyCode" = "currencyCode";
