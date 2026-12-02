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

  const session = await prisma.cashSession.findFirst({ where: { id: sessionId, cashierId: access.userId, closedAt: null }, include: { movements: true } });
  if (!session) return NextResponse.json({ error: "Session ouverte introuvable pour cet utilisateur." }, { status: 404 });

  const movementsNet = session.movements.reduce((sum, movement) => {
    const amount = Number(movement.amount);
    if (movement.type === "IN") return sum + amount;
    if (movement.type === "OUT") return sum - amount;
    return sum;
  }, 0);
  const cashSales = await prisma.sale.aggregate({
    where: { cashierId: access.userId, paymentMethod: "CASH", status: "COMPLETED", createdAt: { gte: session.openedAt, lte: new Date() } },
    _sum: { total: true },
  });
  const expected = Number((Number(session.openingAmount) + movementsNet + Number(cashSales._sum.total || 0)).toFixed(settings.currencyDigits));

  const closed = await prisma.$transaction(async tx => {
    const result = await tx.cashSession.updateMany({
      where: { id: session.id, cashierId: access.userId, closedAt: null },
      data: { closingAmount: new Prisma.Decimal(closingAmount), closedAt: new Date() },
    });
    if (result.count !== 1) throw new Error("CASH_SESSION_ALREADY_CLOSED");
    await tx.auditLog.create({ data: { actorId: access.userId, action: "CASH_CLOSE", entity: "CashSession", entityId: session.id, details: { expected, counted: closingAmount, difference: closingAmount - expected } } });
    return tx.cashSession.findUniqueOrThrow({ where: { id: session.id } });
  });

  return NextResponse.json({ session: closed, expected, counted: closingAmount, difference: Number((closingAmount - expected).toFixed(settings.currencyDigits)) });
}
