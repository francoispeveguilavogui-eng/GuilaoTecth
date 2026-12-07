import assert from "node:assert/strict";
import { after, afterEach, beforeEach, test } from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import { applyStockAdjustment, StockAdjustmentError } from "../src/lib/stock-adjustment";

const prisma = new PrismaClient();
let userId = "";
let productId = "";

beforeEach(async () => {
  const suffix = crypto.randomUUID();
  const user = await prisma.user.create({
    data: { fullName: "Stock integration test", email: `stock-test-${suffix}@example.invalid`, role: "OWNER" },
  });
  userId = user.id;
  const product = await prisma.product.create({
    data: { sku: `STOCK-${suffix}`, name: "Produit test stock", purchasePrice: new Prisma.Decimal("10"), sellingPrice: new Prisma.Decimal("15") },
  });
  productId = product.id;
});

afterEach(async () => {
  await prisma.auditLog.deleteMany({ where: { actorId: userId } });
  await prisma.productBatch.deleteMany({ where: { productId } });
  await prisma.product.deleteMany({ where: { id: productId } });
  await prisma.user.deleteMany({ where: { id: userId } });
});

after(async () => {
  await prisma.$disconnect();
});

async function createBatch(quantity: string, expiryDate: Date | null = null) {
  return prisma.productBatch.create({
    data: {
      productId,
      batchNumber: `LOT-${crypto.randomUUID()}`,
      quantity: new Prisma.Decimal(quantity),
      purchaseCost: new Prisma.Decimal("10"),
      expiryDate,
    },
  });
}

async function adjust(batchId: string, quantity: number, reason: "EXPIRY" | "DAMAGE" | "LOSS" | "INVENTORY_CORRECTION" = "DAMAGE") {
  return prisma.$transaction(
    tx => applyStockAdjustment(tx, { batchId, quantity, reason, note: reason === "INVENTORY_CORRECTION" ? "Comptage physique" : "" }, userId),
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 10000 },
  );
}

test("entrée de lot puis sortie normale : quantité et audit sont exacts", async () => {
  const batch = await createBatch("12.500");
  const result = await adjust(batch.id, 2.25, "DAMAGE");
  const stored = await prisma.productBatch.findUniqueOrThrow({ where: { id: batch.id } });
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: batch.id, action: "STOCK_OUT" } });

  assert.equal(stored.quantity.toString(), "10.25");
  assert.equal(result.before, "12.5");
  assert.equal(result.after, "10.25");
  assert.deepEqual(audit.details, {
    productId,
    batchNumber: batch.batchNumber,
    quantity: 2.25,
    before: "12.5",
    after: "10.25",
    reason: "DAMAGE",
    note: null,
  });
});

test("une sortie supérieure au stock est refusée sans mutation ni audit", async () => {
  const batch = await createBatch("3.000");
  await assert.rejects(adjust(batch.id, 3.001), (error: unknown) =>
    error instanceof StockAdjustmentError && error.code === "INSUFFICIENT_STOCK");
  const stored = await prisma.productBatch.findUniqueOrThrow({ where: { id: batch.id } });
  const audits = await prisma.auditLog.count({ where: { entityId: batch.id, action: "STOCK_OUT" } });
  assert.equal(stored.quantity.toString(), "3");
  assert.equal(audits, 0);
});

test("un lot expiré peut être sorti pour motif EXPIRY", async () => {
  const yesterday = new Date();
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const batch = await createBatch("4.000", yesterday);
  await adjust(batch.id, 1, "EXPIRY");
  const stored = await prisma.productBatch.findUniqueOrThrow({ where: { id: batch.id } });
  assert.equal(stored.quantity.toString(), "3");
});

test("un lot non périmé ou sans date ne peut pas être sorti pour motif EXPIRY", async () => {
  const future = new Date();
  future.setUTCDate(future.getUTCDate() + 10);
  const validBatch = await createBatch("4.000", future);
  const noDateBatch = await createBatch("2.000");
  await assert.rejects(adjust(validBatch.id, 1, "EXPIRY"), (error: unknown) =>
    error instanceof StockAdjustmentError && error.code === "BATCH_NOT_EXPIRED");
  await assert.rejects(adjust(noDateBatch.id, 1, "EXPIRY"), (error: unknown) =>
    error instanceof StockAdjustmentError && error.code === "EXPIRY_DATE_MISSING");
  const [validStored, noDateStored] = await Promise.all([
    prisma.productBatch.findUniqueOrThrow({ where: { id: validBatch.id } }),
    prisma.productBatch.findUniqueOrThrow({ where: { id: noDateBatch.id } }),
  ]);
  assert.equal(validStored.quantity.toString(), "4");
  assert.equal(noDateStored.quantity.toString(), "2");
});

test("deux sorties simultanées ne peuvent jamais rendre le lot négatif", async () => {
  const batch = await createBatch("5.000");
  const outcomes = await Promise.allSettled([
    adjust(batch.id, 4, "LOSS"),
    adjust(batch.id, 4, "LOSS"),
  ]);
  const successes = outcomes.filter(result => result.status === "fulfilled");
  const failures = outcomes.filter(result => result.status === "rejected");

  assert.equal(successes.length, 1, "une seule sortie de 4 doit réussir sur un stock de 5");
  assert.equal(failures.length, 1, "la seconde sortie doit échouer (stock insuffisant ou conflit sérialisable)");
  const stored = await prisma.productBatch.findUniqueOrThrow({ where: { id: batch.id } });
  const audits = await prisma.auditLog.count({ where: { entityId: batch.id, action: "STOCK_OUT" } });
  assert.equal(stored.quantity.toString(), "1");
  assert.ok(stored.quantity.greaterThanOrEqualTo(0));
  assert.equal(audits, 1);
});

test("les quantités d'ajustement conservent la précision de trois décimales", async () => {
  const batch = await createBatch("1.000");
  await assert.rejects(adjust(batch.id, 0.0001), (error: unknown) =>
    error instanceof StockAdjustmentError && error.code === "INVALID_QUANTITY");
  const stored = await prisma.productBatch.findUniqueOrThrow({ where: { id: batch.id } });
  assert.equal(stored.quantity.toString(), "1");
});
