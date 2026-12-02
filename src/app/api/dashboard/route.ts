import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const staff: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "CASHIER", "STOCK_MANAGER", "ACCOUNTANT"];

export async function GET() {
  const access = await requireRole(staff);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });

  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const expiryLimit = new Date(start);
  expiryLimit.setDate(expiryLimit.getDate() + 30);

  const [salesToday, totalToday, productCount, products, expiringBatches, latestSales] = await Promise.all([
    prisma.sale.count({ where: { status: "COMPLETED", createdAt: { gte: start, lt: end } } }),
    prisma.sale.aggregate({ where: { status: "COMPLETED", createdAt: { gte: start, lt: end } }, _sum: { total: true } }),
    prisma.product.count({ where: { status: "ACTIVE" } }),
    prisma.product.findMany({ where: { status: "ACTIVE" }, select: { id: true, minimumStock: true, batches: { select: { quantity: true } } } }),
    prisma.productBatch.count({ where: { quantity: { gt: 0 }, expiryDate: { gte: start, lt: expiryLimit } } }),
    prisma.sale.findMany({
      where: { status: "COMPLETED" }, take: 5, orderBy: { createdAt: "desc" },
      include: { customer: { select: { fullName: true } }, items: { select: { id: true } } },
    }),
  ]);

  const lowStock = products.filter(product => {
    const stock = product.batches.reduce((sum, batch) => sum.add(batch.quantity), new Prisma.Decimal(0));
    return stock.lessThanOrEqualTo(product.minimumStock);
  }).length;

  return NextResponse.json({
    salesToday,
    totalToday: totalToday._sum.total?.toString() ?? "0",
    productCount,
    lowStock,
    expiringBatches,
    latestSales: latestSales.map(sale => ({
      id: sale.id, receiptNumber: sale.receiptNumber, createdAt: sale.createdAt,
      customerName: sale.customer?.fullName ?? "Client comptoir",
      total: sale.total.toString(), currencyCode: sale.currencyCode,
      itemCount: sale.items.length,
    })),
  });
}
