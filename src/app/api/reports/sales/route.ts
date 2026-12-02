import { NextResponse } from "next/server";
import { Prisma, PaymentMethod } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const roles: AppRole[] = ["OWNER", "ADMIN", "ACCOUNTANT"];

export async function GET(request: Request) {
  const access = await requireRole(roles);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const params = new URL(request.url).searchParams;
  const fromRaw = params.get("from");
  const toRaw = params.get("to");
  const cashierId = params.get("cashierId");
  const paymentMethod = params.get("paymentMethod");

  const from = fromRaw ? new Date(fromRaw) : new Date(new Date().setHours(0,0,0,0));
  const to = toRaw ? new Date(toRaw) : new Date();
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to || to.getTime() - from.getTime() > 366 * 24 * 60 * 60 * 1000) {
    return NextResponse.json({ error: "Période invalide (maximum 366 jours)." }, { status: 400 });
  }
  const validMethods = Object.values(PaymentMethod);
  if (paymentMethod && !validMethods.includes(paymentMethod as PaymentMethod)) {
    return NextResponse.json({ error: "Mode de paiement invalide." }, { status: 400 });
  }

  const where: Prisma.SaleWhereInput = {
    status: "COMPLETED",
    createdAt: { gte: from, lte: to },
    ...(cashierId ? { cashierId } : {}),
    ...(paymentMethod ? { paymentMethod: paymentMethod as PaymentMethod } : {}),
  };

  const [sales, aggregate, totalsByCurrency, byCashier, byPaymentMethod, cashiers] = await Promise.all([
    prisma.sale.findMany({
      where, take: 500, orderBy: { createdAt: "desc" },
      include: { cashier: { select: { id: true, fullName: true } }, customer: { select: { fullName: true } }, items: { select: { id: true } } },
    }),
    prisma.sale.aggregate({ where, _count: { id: true } }),
    prisma.sale.groupBy({ by: ["currencyCode"], where, _sum: { total: true }, _count: { id: true } }),
    prisma.sale.groupBy({ by: ["cashierId","currencyCode"], where, _sum: { total: true }, _count: { id: true } }),
    prisma.sale.groupBy({ by: ["paymentMethod","currencyCode"], where, _sum: { total: true }, _count: { id: true } }),
    prisma.user.findMany({ where: { role: { in: ["CASHIER","PHARMACIST","ADMIN","OWNER"] } }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" } }),
  ]);
  const userNames = new Map(cashiers.map(user => [user.id, user.fullName]));
  return NextResponse.json({
    totalsByCurrency: totalsByCurrency.map(row => ({ currencyCode: row.currencyCode, total: row._sum.total?.toString() ?? "0", count: row._count.id })),
    count: aggregate._count.id,
    truncated: sales.length === 500,
    sales: sales.map(sale => ({
      id: sale.id, receiptNumber: sale.receiptNumber, createdAt: sale.createdAt,
      cashierId: sale.cashierId, cashierName: sale.cashier.fullName,
      customerName: sale.customer?.fullName ?? "Client comptoir",
      total: sale.total.toString(), currencyCode: sale.currencyCode, paymentMethod: sale.paymentMethod,
      itemCount: sale.items.length,
    })),
    byCashier: byCashier.map(row => ({ cashierId: row.cashierId, cashierName: userNames.get(row.cashierId) ?? "Utilisateur", currencyCode: row.currencyCode, total: row._sum.total?.toString() ?? "0", count: row._count.id })),
    byPaymentMethod: byPaymentMethod.map(row => ({ paymentMethod: row.paymentMethod, currencyCode: row.currencyCode, total: row._sum.total?.toString() ?? "0", count: row._count.id })),
    cashiers,
  });
}
