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
    prisma.product.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true, sku: true, minimumStock: true, batches: { select: { quantity: true } } } }),
    prisma.productBatch.count({ where: { quantity: { gt: 0 }, expiryDate: { gte: start, lt: expiryLimit } } }),
    prisma.sale.findMany({
      where: { status: "COMPLETED" }, take: 5, orderBy: { createdAt: "desc" },
      include: { customer: { select: { fullName: true } }, items: { select: { id: true } } },
    }),
  ]);

  const stockRows = products.map(product => {
    const stock = product.batches.reduce((sum, batch) => sum.add(batch.quantity), new Prisma.Decimal(0));
    return { id: product.id, name: product.name, sku: product.sku, stock: stock.toNumber(), minimumStock: product.minimumStock.toNumber(), low: stock.lessThanOrEqualTo(product.minimumStock) };
  });
  const lowStockProducts = stockRows.filter(product => product.low).sort((a,b) => a.stock - b.stock).slice(0, 5);
  const lowStock = stockRows.filter(product => product.low).length;
  const expiringSoon = await prisma.productBatch.findMany({
    where: { quantity: { gt: 0 }, expiryDate: { gte: start, lt: expiryLimit } },
    take: 5, orderBy: { expiryDate: "asc" },
    include: { product: { select: { name: true, sku: true } } },
  });

  return NextResponse.json({
    salesToday,
    totalToday: totalToday._sum.total?.toString() ?? "0",
    productCount,
    lowStock,
    expiringBatches,
    lowStockProducts,
    expiringSoon: expiringSoon.map(batch => ({ id: batch.id, productName: batch.product.name, sku: batch.product.sku, batchNumber: batch.batchNumber, quantity: batch.quantity.toString(), expiryDate: batch.expiryDate })),
    latestSales: latestSales.map(sale => ({
      id: sale.id, receiptNumber: sale.receiptNumber, createdAt: sale.createdAt,
      customerName: sale.customer?.fullName ?? "Client comptoir",
      total: sale.total.toString(), currencyCode: sale.currencyCode,
      itemCount: sale.items.length,
    })),
  });
}
