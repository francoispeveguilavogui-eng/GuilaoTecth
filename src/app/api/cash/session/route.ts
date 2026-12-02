import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const roles: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "CASHIER", "ACCOUNTANT"];

export async function GET() {
  const access = await requireRole(roles);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const session = await prisma.cashSession.findFirst({
    where: { cashierId: access.userId, closedAt: null },
    include: { movements: { orderBy: { createdAt: "asc" } } },
  });
  return NextResponse.json(session);
}

export async function POST(request: Request) {
  const access = await requireRole(roles);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  let body: { openingAmount?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const openingAmount = body.openingAmount;
  if (typeof openingAmount !== "number" || !Number.isFinite(openingAmount) || openingAmount < 0) {
    return NextResponse.json({ error: "Le fond de caisse doit être un montant positif ou nul." }, { status: 400 });
  }
  const settings = await prisma.appSettings.findUnique({ where: { id: "main" }, select: { currencyDigits: true } });
  if (!settings) return NextResponse.json({ error: "Paramètres de monnaie indisponibles." }, { status: 503 });
  const factor = 10 ** settings.currencyDigits;
  if (Math.abs(openingAmount * factor - Math.round(openingAmount * factor)) > 0.000001) {
    return NextResponse.json({ error: `Le montant doit respecter ${settings.currencyDigits} décimale(s) pour la monnaie configurée.` }, { status: 400 });
  }
  try {
    const session = await prisma.$transaction(async tx => {
      const opened = await tx.cashSession.create({ data: { cashierId: access.userId, openingAmount: new Prisma.Decimal(openingAmount) } });
      await tx.auditLog.create({ data: { actorId: access.userId, action: "CASH_OPEN", entity: "CashSession", entityId: opened.id, details: { openingAmount } } });
      return opened;
    });
    return NextResponse.json(session, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Vous avez déjà une session de caisse ouverte." }, { status: 409 });
    }
    throw error;
  }
}
