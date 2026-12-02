import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const roles: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "CASHIER", "ACCOUNTANT"];

export async function PATCH(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  const access = await requireRole(roles);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const { sessionId } = await context.params;
  let body: { closingAmount?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const closingAmount = body.closingAmount;
  if (typeof closingAmount !== "number" || !Number.isFinite(closingAmount) || closingAmount < 0) {
    return NextResponse.json({ error: "Le montant compté doit être positif ou nul." }, { status: 400 });
  }
  const settings = await prisma.appSettings.findUnique({ where: { id: "main" }, select: { currencyDigits: true } });
  if (!settings) return NextResponse.json({ error: "Paramètres de monnaie indisponibles." }, { status: 503 });
  const factor = 10 ** settings.currencyDigits;
  if (Math.abs(closingAmount * factor - Math.round(closingAmount * factor)) > 0.000001) {
    return NextResponse.json({ error: `Le montant doit respecter ${settings.currencyDigits} décimale(s) pour la monnaie configurée.` }, { status: 400 });
  }

  try {
    const result = await prisma.$transaction(async tx => {
      // Lock the drawer row first. Cash sales and cash movements acquire the
      // same lock, so closure cannot omit a transaction racing with the count.
      const locked = await tx.$queryRaw<Array<{ id: string; openingAmount: Prisma.Decimal; openedAt: Date }>>`SELECT "id", "openingAmount", "openedAt" FROM "CashSession" WHERE "id" = ${sessionId} AND "cashierId" = ${access.userId} AND "closedAt" IS NULL FOR UPDATE`;
      if (!locked.length) throw new Error("CASH_SESSION_NOT_OPEN");
      const drawer = locked[0];
      const movements = await tx.cashMovement.findMany({ where: { cashSessionId: drawer.id } });
      const movementsNet = movements.reduce((sum, movement) => {
        const amount = Number(movement.amount);
        if (movement.type === "IN") return sum + amount;
        if (movement.type === "OUT") return sum - amount;
        return sum;
      }, 0);
      const now = new Date();
      const cashSales = await tx.sale.aggregate({
        where: {
          cashierId: access.userId,
          paymentMethod: "CASH",
          status: "COMPLETED",
          createdAt: { gte: drawer.openedAt, lte: now },
        },
        _sum: { total: true },
      });
      const expected = Number((Number(drawer.openingAmount) + movementsNet + Number(cashSales._sum.total || 0)).toFixed(settings.currencyDigits));
      const closed = await tx.cashSession.update({
        where: { id: drawer.id },
        data: { closingAmount: new Prisma.Decimal(closingAmount), closedAt: now },
      });
      const difference = Number((closingAmount - expected).toFixed(settings.currencyDigits));
      await tx.auditLog.create({
        data: {
          actorId: access.userId,
          action: "CASH_CLOSE",
          entity: "CashSession",
          entityId: drawer.id,
          details: { expected, counted: closingAmount, difference },
        },
      });
      return { session: closed, expected, counted: closingAmount, difference };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 15000 });
    return NextResponse.json(result);
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "CASH_SESSION_NOT_OPEN") {
      return NextResponse.json({ error: "Session ouverte introuvable pour cet utilisateur." }, { status: 404 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "La caisse a reçu une opération simultanée. Recalculez le montant et réessayez." }, { status: 409 });
    }
    throw error;
  }
}
