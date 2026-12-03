import { NextResponse } from "next/server";
import { PaymentMethod, Prisma, SaleStatus } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const staff: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "CASHIER"];
const managers: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST"];
const methods = Object.values(PaymentMethod);

type SaleRequestItem = { productId?: unknown; quantity?: unknown };
function validQty(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 100000 && Math.abs(value * 1000 - Math.round(value * 1000)) < 0.000001;
}

export async function GET() {
  const access = await requireRole(staff);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const sales = await prisma.sale.findMany({
    take: 50, orderBy: { createdAt: "desc" },
    include: { items: { include: { product: { select: { name: true, sku: true } } } } },
  });
  return NextResponse.json(sales);
}

export async function POST(request: Request) {
  const access = await requireRole(staff);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 100) {
    return NextResponse.json({ error: "La vente doit contenir entre 1 et 100 lignes." }, { status: 400 });
  }
  const items = body.items as SaleRequestItem[];
  if (items.some(item => typeof item.productId !== "string" || !validQty(item.quantity))) {
    return NextResponse.json({ error: "Produit ou quantité invalide." }, { status: 400 });
  }
  const paymentMethod = body.paymentMethod;
  if (typeof paymentMethod !== "string" || !methods.includes(paymentMethod as PaymentMethod)) {
    return NextResponse.json({ error: "Mode de paiement invalide." }, { status: 400 });
  }
  const paymentCurrencyCode = typeof body.paymentCurrencyCode === "string" ? body.paymentCurrencyCode : "GNF";
  if (!["GNF", "USD", "EUR", "XOF", "XAF"].includes(paymentCurrencyCode)) {
    return NextResponse.json({ error: "Devise de paiement non prise en charge." }, { status: 400 });
  }
  if (paymentMethod === PaymentMethod.CASH && paymentCurrencyCode !== "GNF") {
    return NextResponse.json({
      error: "Les encaissements en espèces en devise étrangère seront disponibles lorsque la caisse gérera des soldes séparés par devise. Utilisez le GNF pour les espèces ou choisissez un paiement électronique.",
    }, { status: 400 });
  }
  if (paymentMethod === PaymentMethod.CREDIT || paymentMethod === PaymentMethod.INSURANCE) {
    return NextResponse.json({
      error: "Le crédit client et la prise en charge assurance nécessitent un module de suivi des créances, pas encore activé. Choisissez un paiement encaissé.",
    }, { status: 400 });
  }
  const discount = body.discount ?? 0;
  if (typeof discount !== "number" || !Number.isFinite(discount) || discount !== 0) {
    return NextResponse.json({ error: "Les remises seront activées après l'ajout des règles de validation et d'audit." }, { status: 400 });
  }
  const customerId = typeof body.customerId === "string" && body.customerId ? body.customerId : null;
  if ((paymentMethod === PaymentMethod.CREDIT || paymentMethod === PaymentMethod.INSURANCE) && !customerId) {
    return NextResponse.json({ error: "Un client doit être associé aux ventes à crédit ou assurance." }, { status: 400 });
  }

  try {
    const sale = await prisma.$transaction(async tx => {
      const settings = await tx.appSettings.findUnique({ where: { id: "main" } });
      if (!settings) throw new Error("APP_SETTINGS_MISSING");
      if (settings.currencyCode !== "GNF") throw new Error("BASE_CURRENCY_MUST_BE_GNF");
      const paymentCurrency = await tx.currencyConfig.findUnique({ where: { code: paymentCurrencyCode } });
      if (!paymentCurrency || !paymentCurrency.enabled) throw new Error("PAYMENT_CURRENCY_DISABLED");
      if (customerId && !(await tx.customer.findUnique({ where: { id: customerId } }))) {
        throw new Error("CUSTOMER_NOT_FOUND");
      }
      const cashSession = paymentMethod === PaymentMethod.CASH
        ? await tx.cashSession.findFirst({ where: { cashierId: access.userId, closedAt: null } })
        : null;
      if (paymentMethod === PaymentMethod.CASH && !cashSession) throw new Error("CASH_SESSION_REQUIRED");
      if (cashSession) {
        // Serialize cash sales with cash movements and drawer closure. If the
        // drawer was closed while this request was preparing the sale, the
        // lock query returns no row and the sale is rejected.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "CashSession" WHERE "id" = ${cashSession.id} AND "cashierId" = ${access.userId} AND "closedAt" IS NULL FOR UPDATE`;
        if (!locked.length) throw new Error("CASH_SESSION_REQUIRED");
      }

      // Merge duplicate product lines before stock deduction to prevent over-selling.
      const quantities = new Map<string, number>();
      for (const item of items) {
        const id = item.productId as string;
        quantities.set(id, (quantities.get(id) || 0) + (item.quantity as number));
      }

      const currencyDigits = settings.currencyDigits;
      const currencyFactor = 10 ** currencyDigits;
      const productLines: Array<{ productId: string; quantity: number; unitPrice: Prisma.Decimal; lineTotalUnits: number; batches: Array<{ id: string; quantity: Prisma.Decimal; expiryDate: Date | null; createdAt: Date }> }> = [];
      let subtotalUnits = 0;

      for (const [productId, quantity] of quantities) {
        const product = await tx.product.findUnique({
          where: { id: productId },
          include: { batches: { where: { quantity: { gt: 0 }, OR: [{ expiryDate: null }, { expiryDate: { gte: new Date(new Date().setUTCHours(0, 0, 0, 0)) } }] }, orderBy: [{ expiryDate: "asc" }, { createdAt: "asc" }] } },
        });
        if (!product || product.status !== "ACTIVE") throw new Error("PRODUCT_NOT_FOUND");
        const unitPrice = new Prisma.Decimal(product.sellingPrice);
        const lineUnits = Math.round(unitPrice.toNumber() * currencyFactor * quantity);
        subtotalUnits += lineUnits;
        productLines.push({ productId, quantity, unitPrice, lineTotalUnits: lineUnits, batches: product.batches });
      }

      const discountUnits = Math.round(discount * currencyFactor);
      if (discountUnits > subtotalUnits) throw new Error("DISCOUNT_TOO_LARGE");
      const totalUnits = subtotalUnits - discountUnits;
      const sale = await tx.sale.create({
        data: {
          receiptNumber: `GT-${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${randomUUID().slice(0, 8).toUpperCase()}`,
          status: SaleStatus.COMPLETED,
          customerId,
          cashierId: access.userId,
          subtotal: new Prisma.Decimal((subtotalUnits / currencyFactor).toFixed(currencyDigits)),
          discount: new Prisma.Decimal((discountUnits / currencyFactor).toFixed(currencyDigits)),
          total: new Prisma.Decimal((totalUnits / currencyFactor).toFixed(currencyDigits)),
          currencyCode: settings.currencyCode,
          paymentCurrencyCode: paymentCurrency.code,
          exchangeRateToBase: paymentCurrency.rateToBase,
          paidAmount: new Prisma.Decimal(((totalUnits / currencyFactor) / paymentCurrency.rateToBase.toNumber()).toFixed(paymentCurrency.digits)),
          paymentMethod: paymentMethod as PaymentMethod,
        },
      });

      for (const line of productLines) {
        let remaining = Math.round(line.quantity * 1000);
        const lineTotalUnits = line.lineTotalUnits;
        let allocatedLineUnits = 0;
        for (const batch of line.batches) {
          if (remaining <= 0) break;
          const available = Math.max(0, Math.round(batch.quantity.toNumber() * 1000));
          const take = Math.min(remaining, available);
          if (take <= 0) continue;
          const changed = await tx.productBatch.updateMany({
            where: { id: batch.id, quantity: { gte: new Prisma.Decimal((take / 1000).toFixed(3)) } },
            data: { quantity: { decrement: new Prisma.Decimal((take / 1000).toFixed(3)) } },
          });
          if (changed.count !== 1) throw new Error("STOCK_CONFLICT");
          const allocatedUnits = take === remaining
            ? lineTotalUnits - allocatedLineUnits
            : Math.min(lineTotalUnits - allocatedLineUnits, Math.round(line.unitPrice.toNumber() * currencyFactor * (take / 1000)));
          allocatedLineUnits += allocatedUnits;
          await tx.saleItem.create({
            data: {
              saleId: sale.id, productId: line.productId, batchId: batch.id,
              quantity: new Prisma.Decimal((take / 1000).toFixed(3)),
              unitPrice: line.unitPrice,
              discount: new Prisma.Decimal(0),
              lineTotal: new Prisma.Decimal((allocatedUnits / currencyFactor).toFixed(currencyDigits)),
            },
          });
          remaining -= take;
        }
        if (remaining > 0) throw new Error("INSUFFICIENT_STOCK");
      }

      if (cashSession) {
        await tx.cashMovement.create({
          data: { cashSessionId: cashSession.id, type: "SALE", amount: sale.total, note: sale.receiptNumber },
        });
      }
      await tx.auditLog.create({ data: { actorId: access.userId, action: "SALE_COMPLETED", entity: "Sale", entityId: sale.id, details: { receiptNumber: sale.receiptNumber, total: sale.total.toString(), currencyCode: sale.currencyCode, paymentCurrencyCode: sale.paymentCurrencyCode, paidAmount: sale.paidAmount.toString(), exchangeRateToBase: sale.exchangeRateToBase.toString(), itemCount: productLines.length, cashSessionId: cashSession?.id ?? null } } });
      return tx.sale.findUniqueOrThrow({
        where: { id: sale.id },
        include: { items: { include: { product: { select: { name: true, sku: true } } } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 15000 });

    return NextResponse.json(sale, { status: 201 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const known: Record<string, [number, string]> = {
      PRODUCT_NOT_FOUND: [404, "Un produit est introuvable ou inactif."],
      CUSTOMER_NOT_FOUND: [404, "Client introuvable."],
      DISCOUNT_TOO_LARGE: [400, "La remise dépasse le sous-total."],
      INSUFFICIENT_STOCK: [409, "Stock insuffisant pour finaliser cette vente."],
      STOCK_CONFLICT: [409, "Le stock a changé simultanément. Recommencez la vente."],
      APP_SETTINGS_MISSING: [503, "Paramètres de la pharmacie indisponibles."],
      BASE_CURRENCY_MUST_BE_GNF: [503, "Le GNF doit être configuré comme devise de référence."],
      PAYMENT_CURRENCY_DISABLED: [400, "Cette devise de paiement n’est pas activée par l’administrateur."],
      CASH_SESSION_REQUIRED: [409, "Ouvrez votre caisse avant d’encaisser une vente en espèces."],
    };
    if (known[code]) return NextResponse.json({ error: known[code][1] }, { status: known[code][0] });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "Conflit de stock concurrent. Réessayez la vente." }, { status: 409 });
    }
    throw error;
  }
}
