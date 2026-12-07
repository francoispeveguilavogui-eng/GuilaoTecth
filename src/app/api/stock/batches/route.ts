import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const staff: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "CASHIER", "STOCK_MANAGER", "ACCOUNTANT"];
const managers: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "STOCK_MANAGER"];
const MAX_QUANTITY = new Prisma.Decimal("99999999999.999");
const MAX_MONEY = new Prisma.Decimal("999999999999.99");

export async function GET(request: Request) {
  const access = await requireRole(staff);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const params = new URL(request.url).searchParams;
  const productId = params.get("productId");
  const q = (params.get("q") || "").trim().slice(0, 100);
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(params.get("limit") || "25", 10) || 25));
  const where: Prisma.ProductBatchWhereInput = {
    ...(productId ? { productId } : {}),
    ...(q ? {
      OR: [
        { batchNumber: { contains: q, mode: "insensitive" } },
        { product: { name: { contains: q, mode: "insensitive" } } },
        { product: { sku: { contains: q, mode: "insensitive" } } },
      ],
    } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.productBatch.findMany({
      where, skip: (page - 1) * pageSize, take: pageSize,
      include: { product: { select: { id: true, name: true, sku: true } } },
      orderBy: [{ expiryDate: "asc" }, { createdAt: "asc" }],
    }),
    prisma.productBatch.count({ where }),
  ]);
  return NextResponse.json({ items, page, pageSize, total, pages: Math.ceil(total / pageSize) });
}

export async function POST(request: Request) {
  const access = await requireRole(managers);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const productId = typeof body.productId === "string" ? body.productId : "";
  const batchNumber = typeof body.batchNumber === "string" ? body.batchNumber.trim().slice(0, 80) : "";
  const quantity = body.quantity;
  const purchaseCost = body.purchaseCost;
  const expiryDate = body.expiryDate ? new Date(String(body.expiryDate)) : null;
  if (!productId || !batchNumber || typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_QUANTITY.toNumber() ||
      Math.abs(quantity * 1000 - Math.round(quantity * 1000)) > 0.000001 ||
      typeof purchaseCost !== "number" || !Number.isFinite(purchaseCost) || purchaseCost < 0 || purchaseCost > MAX_MONEY.toNumber() ||
      (expiryDate && Number.isNaN(expiryDate.getTime()))) {
    return NextResponse.json({ error: "Produit, lot, quantité et coût valides sont requis." }, { status: 400 });
  }
  const settings = await prisma.appSettings.findUnique({ where: { id: "main" }, select: { currencyDigits: true } });
  if (!settings) return NextResponse.json({ error: "Paramètres de monnaie indisponibles." }, { status: 503 });
  const factor = 10 ** settings.currencyDigits;
  if (!Number.isSafeInteger(Math.round(purchaseCost * factor)) || Math.abs(purchaseCost * factor - Math.round(purchaseCost * factor)) > 0.000001) {
    return NextResponse.json({ error: "Le coût d’achat doit respecter la précision de la monnaie configurée." }, { status: 400 });
  }
  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product || product.status !== "ACTIVE") return NextResponse.json({ error: "Produit actif introuvable." }, { status: 404 });
  try {
    const batch = await prisma.$transaction(async tx => {
      const created = await tx.productBatch.create({
        data: {
          productId, batchNumber, expiryDate,
          quantity: new Prisma.Decimal(quantity),
          purchaseCost: new Prisma.Decimal(purchaseCost),
        },
      });
      await tx.auditLog.create({ data: { actorId: access.userId, action: "STOCK_IN", entity: "ProductBatch", entityId: created.id, details: { productId, batchNumber, quantity } } });
      return created;
    });
    return NextResponse.json(batch, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Ce numéro de lot existe déjà pour ce produit." }, { status: 409 });
    }
    throw error;
  }
}
