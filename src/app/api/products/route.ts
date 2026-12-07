import { NextResponse } from "next/server";
import { ProductStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const staff: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "CASHIER", "STOCK_MANAGER", "ACCOUNTANT"];
const managers: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "STOCK_MANAGER"];

function positiveOrZero(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

const MAX_MONEY = 999999999999.99;
const MAX_STOCK = 99999999999.999;

function matchesCurrencyPrecision(value: number, digits: number): boolean {
  const factor = 10 ** digits;
  return Math.abs(value * factor - Math.round(value * factor)) < 0.000001;
}

export async function GET(request: Request) {
  const access = await requireRole(staff);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
  const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") || "25", 10) || 25));
  const sellableFrom = new Date();
  sellableFrom.setHours(0, 0, 0, 0);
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
      include: { category: true, batches: { where: { quantity: { gt: 0 }, OR: [{ expiryDate: null }, { expiryDate: { gte: sellableFrom } }] }, select: { quantity: true } } },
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

  if (!sku || !name || !positiveOrZero(purchasePrice) || !positiveOrZero(sellingPrice) || !positiveOrZero(minimumStock) || (purchasePrice as number) > MAX_MONEY || (sellingPrice as number) > MAX_MONEY || (minimumStock as number) > MAX_STOCK ||
      Math.abs((minimumStock as number) * 1000 - Math.round((minimumStock as number) * 1000)) > 0.000001) {
    return NextResponse.json({ error: "SKU, nom et prix valides sont obligatoires." }, { status: 400 });
  }
  if (categoryId && !(await prisma.category.findUnique({ where: { id: categoryId } }))) {
    return NextResponse.json({ error: "Catégorie inconnue." }, { status: 400 });
  }

  try {
    const product = await prisma.$transaction(async tx => {
      // Serialize first-product creation with denomination changes.
      const settingsLock = await tx.$queryRaw<Array<{ id: string; currencyDigits: number }>>`UPDATE "AppSettings" SET "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = 'main' RETURNING "id", "currencyDigits"`;
      if (!settingsLock.length) throw new Error("APP_SETTINGS_MISSING");
      const digits = settingsLock[0].currencyDigits;
      if (!matchesCurrencyPrecision(purchasePrice as number, digits) || !matchesCurrencyPrecision(sellingPrice as number, digits)) {
        throw new Error("PRODUCT_PRICE_PRECISION");
      }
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
    const code = error instanceof Error ? error.message : "";
    if (code === "APP_SETTINGS_MISSING") return NextResponse.json({ error: "Paramètres de monnaie indisponibles." }, { status: 503 });
    if (code === "PRODUCT_PRICE_PRECISION") return NextResponse.json({ error: "Les prix doivent respecter la précision de la monnaie configurée." }, { status: 400 });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "SKU ou code-barres déjà utilisé." }, { status: 409 });
    }
    throw error;
  }
}

export async function PATCH(request: Request) {
  const access = await requireRole(managers);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const productId = typeof body.productId === "string" ? body.productId : "";
  if (!productId) return NextResponse.json({ error: "Identifiant produit requis." }, { status: 400 });
  const data: Prisma.ProductUpdateInput = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) return NextResponse.json({ error: "Nom invalide." }, { status: 400 });
    data.name = body.name.trim().slice(0,160);
  }
  if (body.sku !== undefined) {
    if (typeof body.sku !== "string" || !body.sku.trim()) return NextResponse.json({ error: "SKU invalide." }, { status: 400 });
    data.sku = body.sku.trim().slice(0,64);
  }
  if (body.barcode !== undefined) data.barcode = typeof body.barcode === "string" && body.barcode.trim() ? body.barcode.trim().slice(0,64) : null;
  if (body.categoryId !== undefined) {
    const categoryId = typeof body.categoryId === "string" && body.categoryId ? body.categoryId : null;
    if (categoryId && !(await prisma.category.findUnique({where:{id:categoryId}}))) return NextResponse.json({error:"Catégorie inconnue."},{status:400});
    data.category = categoryId ? {connect:{id:categoryId}} : {disconnect:true};
  }
  for (const key of ["purchasePrice","sellingPrice","minimumStock"] as const) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== "number" || !Number.isFinite(body[key]) || body[key] < 0 || body[key] > (key === "minimumStock" ? MAX_STOCK : MAX_MONEY)) return NextResponse.json({error:`Valeur invalide : ${key}.`},{status:400});
      data[key] = new Prisma.Decimal(body[key]);
    }
  }
  if (body.minimumStock !== undefined && Math.abs((body.minimumStock as number) * 1000 - Math.round((body.minimumStock as number) * 1000)) > 0.000001) {
    return NextResponse.json({ error: "Le seuil de stock doit respecter au maximum 3 décimales." }, { status: 400 });
  }
  if (body.purchasePrice !== undefined || body.sellingPrice !== undefined) {
    const settings = await prisma.appSettings.findUnique({ where: { id: "main" }, select: { currencyDigits: true } });
    if (!settings) return NextResponse.json({ error: "Paramètres de monnaie indisponibles." }, { status: 503 });
    if ((body.purchasePrice !== undefined && !matchesCurrencyPrecision(body.purchasePrice as number, settings.currencyDigits)) ||
        (body.sellingPrice !== undefined && !matchesCurrencyPrecision(body.sellingPrice as number, settings.currencyDigits))) {
      return NextResponse.json({ error: "Les prix doivent respecter la précision de la monnaie configurée." }, { status: 400 });
    }
  }
  if (body.unit !== undefined) {
    if (typeof body.unit !== "string" || !body.unit.trim()) return NextResponse.json({error:"Unité invalide."},{status:400});
    data.unit = body.unit.trim().slice(0,24);
  }
  if (body.status !== undefined) {
    if (body.status !== "ACTIVE" && body.status !== "INACTIVE") return NextResponse.json({error:"Statut invalide."},{status:400});
    data.status = body.status as ProductStatus;
  }
  try {
    const product = await prisma.$transaction(async tx => {
      const updated = await tx.product.update({where:{id:productId},data,include:{category:true}});
      await tx.auditLog.create({data:{actorId:access.userId,action:body.status==="INACTIVE"?"PRODUCT_DEACTIVATED":"PRODUCT_UPDATED",entity:"Product",entityId:productId,details:{sku:updated.sku,name:updated.name}}});
      return updated;
    });
    return NextResponse.json(product);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NextResponse.json({error:"SKU ou code-barres déjà utilisé."},{status:409});
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return NextResponse.json({error:"Produit introuvable."},{status:404});
    throw error;
  }
}
