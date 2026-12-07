import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";
import { applyStockAdjustment, STOCK_ADJUSTMENT_REASONS, StockAdjustmentError, type StockAdjustmentReason } from "@/lib/stock-adjustment";

const managers: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "STOCK_MANAGER"];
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
      typeof reason !== "string" || !STOCK_ADJUSTMENT_REASONS.includes(reason as StockAdjustmentReason)) {
    return NextResponse.json({ error: "Lot, quantité et motif d’ajustement valides sont requis." }, { status: 400 });
  }
  if (reason === "INVENTORY_CORRECTION" && note.length < 5) {
    return NextResponse.json({ error: "Une justification d’au moins 5 caractères est requise pour une correction d’inventaire." }, { status: 400 });
  }

  try {
    const result = await prisma.$transaction(
      tx => applyStockAdjustment(tx, { batchId, quantity, reason: reason as StockAdjustmentReason, note }, access.userId),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 10000 },
    );
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof StockAdjustmentError) {
      const errors: Record<StockAdjustmentError["code"], [number, string]> = {\n        INVALID_QUANTITY: [400, "La quantité doit être positive et respecter au maximum 3 décimales."],
        BATCH_NOT_FOUND: [404, "Lot introuvable."],
        INSUFFICIENT_STOCK: [409, "Stock insuffisant pour cet ajustement."],
        EXPIRY_DATE_MISSING: [400, "Ce lot ne possède pas de date de péremption."],
        BATCH_NOT_EXPIRED: [400, "Ce lot n’est pas encore périmé."],
      };
      return NextResponse.json({ error: errors[error.code][1] }, { status: errors[error.code][0] });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "Conflit simultané de stock. Réessayez." }, { status: 409 });
    }
    throw error;
  }
}
