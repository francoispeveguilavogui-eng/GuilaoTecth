import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const roles: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "CASHIER", "ACCOUNTANT"];

export async function POST(request: Request) {
  const access = await requireRole(roles);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  let body: { type?: unknown; amount?: unknown; note?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const type = body.type;
  const amount = body.amount;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 240) : null;
  if ((type !== "IN" && type !== "OUT") || typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "Type ou montant de mouvement invalide." }, { status: 400 });
  }
  const settings = await prisma.appSettings.findUnique({ where: { id: "main" }, select: { currencyDigits: true } });
  if (!settings) return NextResponse.json({ error: "Paramètres de monnaie indisponibles." }, { status: 503 });
  const factor = 10 ** settings.currencyDigits;
  if (Math.abs(amount * factor - Math.round(amount * factor)) > 0.000001) {
    return NextResponse.json({ error: `Le montant doit respecter ${settings.currencyDigits} décimale(s) pour la monnaie configurée.` }, { status: 400 });
  }
  const session = await prisma.cashSession.findFirst({ where: { cashierId: access.userId, closedAt: null } });
  if (!session) return NextResponse.json({ error: "Ouvrez d’abord une session de caisse." }, { status: 409 });

  try {
    const movement = await prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "CashSession" WHERE "id" = ${session.id} AND "cashierId" = ${access.userId} AND "closedAt" IS NULL FOR UPDATE`;
      if (!locked.length) throw new Error("CASH_SESSION_REQUIRED");
      const created = await tx.cashMovement.create({ data: { cashSessionId: session.id, type, amount: new Prisma.Decimal(amount), note } });
      await tx.auditLog.create({ data: { actorId: access.userId, action: type === "IN" ? "CASH_DEPOSIT" : "CASH_WITHDRAWAL", entity: "CashMovement", entityId: created.id, details: { amount, note } } });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 10000 });
    return NextResponse.json(movement, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "CASH_SESSION_REQUIRED") {
      return NextResponse.json({ error: "La caisse a été clôturée. Ouvrez une nouvelle session." }, { status: 409 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "Mouvement de caisse simultané. Réessayez." }, { status: 409 });
    }
    throw error;
  }
}
