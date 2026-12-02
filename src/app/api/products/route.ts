import { NextResponse } from "next/server";
import { ProductStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const staff: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "CASHIER", "STOCK_MANAGER", "ACCOUNTANT"];
const managers: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "STOCK_MANAGER"];

function positiveOrZero(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export async function GET(request: Request) {
  const access = await requireRole(staff);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
  const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") || "25", 10) || 25));
  const where: Prisma.ProductWhereInput = {
    status: ProductStatus.ACTIVE,
    ...(q ? {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { sku: { contains: q, mode: "insensitive" } },
        { barcode: { contains: q } },
      ],
    } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.product.findMany({
      where, orderBy: { name: "asc" }, skip: (page - 1) * pageSize, take: pageSize,
      include: { category: true, batches: { select: { quantity: true } } },
    }),
    prisma.product.count({ where }),
  ]);

  return NextResponse.json({
    items: items.map(({ batches, ...product }) => ({
      ...product,
      stockQuantity: batches.reduce((sum, batch) => sum + Number(batch.quantity), 0),
    })),
    page, pageSize, total, pages: Math.ceil(total / pageSize),
  });
}

export async function POST(request: Request) {
  const access = await requireRole(managers);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  const sku = typeof body.sku === "string" ? body.sku.trim().slice(0, 64) : "";
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 160) : "";
  const barcode = typeof body.barcode === "string" ? body.barcode.trim().slice(0, 64) : null;
  const categoryId = typeof body.categoryId === "string" && body.categoryId ? body.categoryId : null;
  const unit = typeof body.unit === "string" ? body.unit.trim().slice(0, 24) : "unit";
  const purchasePrice = body.purchasePrice;
  const sellingPrice = body.sellingPrice;
  const minimumStock = body.minimumStock ?? 0;

  if (!sku || !name || !positiveOrZero(purchasePrice) || !positiveOrZero(sellingPrice) || !positiveOrZero(minimumStock)) {
    return NextResponse.json({ error: "SKU, nom et prix valides sont obligatoires." }, { status: 400 });
  }
  if (categoryId && !(await prisma.category.findUnique({ where: { id: categoryId } }))) {
    return NextResponse.json({ error: "Catégorie inconnue." }, { status: 400 });
  }

  try {
    const product = await prisma.$transaction(async tx => {
      const created = await tx.product.create({
        data: {
          sku, name, barcode: barcode || null, categoryId, unit: unit || "unit",
          purchasePrice: new Prisma.Decimal(purchasePrice),
          sellingPrice: new Prisma.Decimal(sellingPrice),
          minimumStock: new Prisma.Decimal(minimumStock),
        },
        include: { category: true },
      });
      await tx.auditLog.create({ data: { actorId: access.userId, action: "CREATE", entity: "Product", entityId: created.id, details: { sku: created.sku, name: created.name } } });
      return created;
    });
    return NextResponse.json(product, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "SKU ou code-barres déjà utilisé." }, { status: 409 });
    }
    throw error;
  }
}
