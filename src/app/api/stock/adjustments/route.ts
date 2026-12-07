import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const managers: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "STOCK_MANAGER"];
const reasons = ["EXPIRY", "DAMAGE", "LOSS", "INVENTORY_CORRECTION"] as const;
type AdjustmentReason = typeof reasons[number];
const MAX_QUANTITY = 99999999999.999;

export async function POST(request: Request) {
  const access = await requireRole(managers);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  const batchId = typeof body.batchId === "string" ? body.batchId : "";
  const quantity = body.quantity;
  const reason = body.reason;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";

  if (!batchId || typeof quantity !== "number" || !Number.isFinite(quantity) ||
      quantity <= 0 || quantity > MAX_QUANTITY ||
      Math.abs(quantity * 1000 - Math.round(quantity * 1000)) > 0.000001 ||
      typeof reason !== "string" || !reasons.includes(reason as AdjustmentReason)) {
    return NextResponse.json({ error: "Lot, quantité et motif d’ajustement valides sont requis." }, { status: 400 });
  }
  if (reason === "INVENTORY_CORRECTION" && note.length < 5) {
    return NextResponse.json({ error: "Une justification d’au moins 5 caractères est requise pour une correction d’inventaire." }, { status: 400 });
  }

  try {
    const result = await prisma.$transaction(async tx => {
      const rows = await tx.$queryRaw<Array<{
        id: string;
        productId: string;
        batchNumber: string;
        expiryDate: Date | null;
        quantity: Prisma.Decimal;
      }>>`SELECT "id", "productId", "batchNumber", "expiryDate", "quantity"
          FROM "ProductBatch" WHERE "id" = ${batchId} FOR UPDATE`;
      const batch = rows[0];
      if (!batch) throw new Error("BATCH_NOT_FOUND");

      const before = new Prisma.Decimal(batch.quantity);
      const amount = new Prisma.Decimal(quantity);
      if (before.lessThan(amount)) throw new Error("INSUFFICIENT_STOCK");

      if (reason === "EXPIRY") {
        if (!batch.expiryDate) throw new Error("EXPIRY_DATE_MISSING");
        const today = new Date();
        today.setUTCHours(0, 0, 0, 0);
        const expiryDay = new Date(batch.expiryDate);
        expiryDay.setUTCHours(0, 0, 0, 0);
        if (expiryDay >= today) throw new Error("BATCH_NOT_EXPIRED");
      }

      const update = await tx.productBatch.updateMany({
        where: { id: batchId, quantity: { gte: amount } },
        data: { quantity: { decrement: amount } },
      });
      if (update.count !== 1) throw new Error("INSUFFICIENT_STOCK");

      const after = before.minus(amount);
      await tx.auditLog.create({
        data: {
          actorId: access.userId,
          action: "STOCK_OUT",
          entity: "ProductBatch",
          entityId: batchId,
          details: {
            productId: batch.productId,
            batchNumber: batch.batchNumber,
            quantity,
            before: before.toString(),
            after: after.toString(),
            reason,
            note: note || null,
          },
        },
      });
      return { batchId, productId: batch.productId, batchNumber: batch.batchNumber, quantity: amount.toString(), before: before.toString(), after: after.toString(), reason };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 10000 });

    return NextResponse.json(result);
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const errors: Record<string, [number, string]> = {
      BATCH_NOT_FOUND: [404, "Lot introuvable."],
      INSUFFICIENT_STOCK: [409, "Stock insuffisant pour cet ajustement."],
      EXPIRY_DATE_MISSING: [400, "Ce lot ne possède pas de date de péremption."],
      BATCH_NOT_EXPIRED: [400, "Ce lot n’est pas encore périmé."],
    };
    if (errors[code]) return NextResponse.json({ error: errors[code][1] }, { status: errors[code][0] });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "Conflit simultané de stock. Réessayez." }, { status: 409 });
    }
    throw error;
  }
}
