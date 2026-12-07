import { Prisma } from "@prisma/client";

export const STOCK_ADJUSTMENT_REASONS = ["EXPIRY", "DAMAGE", "LOSS", "INVENTORY_CORRECTION"] as const;
export type StockAdjustmentReason = typeof STOCK_ADJUSTMENT_REASONS[number];

export class StockAdjustmentError extends Error {
  constructor(public readonly code: "INVALID_QUANTITY" | "BATCH_NOT_FOUND" | "INSUFFICIENT_STOCK" | "EXPIRY_DATE_MISSING" | "BATCH_NOT_EXPIRED") {
    super(code);
    this.name = "StockAdjustmentError";
  }
}

export async function applyStockAdjustment(
  tx: Prisma.TransactionClient,
  input: { batchId: string; quantity: number; reason: StockAdjustmentReason; note?: string },
  actorId: string,
) {
  if (!Number.isFinite(input.quantity) || input.quantity <= 0 || input.quantity > 99999999999.999 ||\n      Math.abs(input.quantity * 1000 - Math.round(input.quantity * 1000)) > 0.000001) {\n    throw new StockAdjustmentError("INVALID_QUANTITY");\n  }\n\n  const rows = await tx.$queryRaw<Array<{
    id: string;
    productId: string;
    batchNumber: string;
    expiryDate: Date | null;
    quantity: Prisma.Decimal;
  }>>`SELECT "id", "productId", "batchNumber", "expiryDate", "quantity"
      FROM "ProductBatch" WHERE "id" = ${input.batchId} FOR UPDATE`;
  const batch = rows[0];
  if (!batch) throw new StockAdjustmentError("BATCH_NOT_FOUND");

  const before = new Prisma.Decimal(batch.quantity);
  const amount = new Prisma.Decimal(input.quantity);
  if (before.lessThan(amount)) throw new StockAdjustmentError("INSUFFICIENT_STOCK");

  if (input.reason === "EXPIRY") {
    if (!batch.expiryDate) throw new StockAdjustmentError("EXPIRY_DATE_MISSING");
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const expiryDay = new Date(batch.expiryDate);
    expiryDay.setUTCHours(0, 0, 0, 0);
    if (expiryDay >= today) throw new StockAdjustmentError("BATCH_NOT_EXPIRED");
  }

  const update = await tx.productBatch.updateMany({
    where: { id: input.batchId, quantity: { gte: amount } },
    data: { quantity: { decrement: amount } },
  });
  if (update.count !== 1) throw new StockAdjustmentError("INSUFFICIENT_STOCK");

  const after = before.minus(amount);
  const note = input.note?.trim().slice(0, 500) || null;
  await tx.auditLog.create({
    data: {
      actorId,
      action: "STOCK_OUT",
      entity: "ProductBatch",
      entityId: input.batchId,
      details: {
        productId: batch.productId,
        batchNumber: batch.batchNumber,
        quantity: input.quantity,
        before: before.toString(),
        after: after.toString(),
        reason: input.reason,
        note,
      },
    },
  });
  return {
    batchId: input.batchId,
    productId: batch.productId,
    batchNumber: batch.batchNumber,
    quantity: amount.toString(),
    before: before.toString(),
    after: after.toString(),
    reason: input.reason,
  };
}
