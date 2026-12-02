import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/require-admin";

const currencyOptions = [
  { code: "GNF", symbol: "FG", digits: 0 },
  { code: "XOF", symbol: "CFA", digits: 0 },
  { code: "XAF", symbol: "FCFA", digits: 0 },
  { code: "EUR", symbol: "€", digits: 2 },
  { code: "USD", symbol: "$", digits: 2 },
] as const;

export async function GET() {
  const settings = await prisma.appSettings.findUnique({ where: { id: "main" } });

  if (!settings) {
    return NextResponse.json({ error: "Paramètres introuvables." }, { status: 503 });
  }

  return NextResponse.json({
    currencyCode: settings.currencyCode,
    currencySymbol: settings.currencySymbol,
    currencyDigits: settings.currencyDigits,
  });
}

export async function PATCH(request: Request) {
  const access = await requireAdmin();
  if (!access.ok) {
    return NextResponse.json({ error: access.message }, { status: access.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || !("currencyCode" in body)) {
    return NextResponse.json({ error: "Code de monnaie requis." }, { status: 400 });
  }

  const code = (body as { currencyCode?: unknown }).currencyCode;
  if (typeof code !== "string") {
    return NextResponse.json({ error: "Code de monnaie invalide." }, { status: 400 });
  }

  const currency = currencyOptions.find((item) => item.code === code);
  if (!currency) {
    return NextResponse.json({ error: "Monnaie non prise en charge." }, { status: 400 });
  }

  const current = await prisma.appSettings.findUnique({ where: { id: "main" } });
  if (current?.currencyCode !== currency.code) {
    // Product prices do not carry a separate currency field. Changing the
    // store currency after financial records exist would silently reinterpret
    // inventory prices, so lock the denomination until a reviewed conversion
    // workflow is implemented.
    const [productCount, saleCount, purchaseCount] = await Promise.all([
      prisma.product.count(),
      prisma.sale.count(),
      prisma.purchase.count(),
    ]);
    if (productCount > 0 || saleCount > 0 || purchaseCount > 0) {
      return NextResponse.json({
        error: "La monnaie est verrouillée après la création du catalogue ou d’une opération financière, car les prix existants ne sont pas convertis automatiquement.",
      }, { status: 409 });
    }
  }

  const settings = await prisma.$transaction(async tx => {
    const saved = await tx.appSettings.upsert({
      where: { id: "main" },
      create: {
        id: "main",
        storeName: "GuilaoTecth",
        currencyCode: currency.code,
        currencySymbol: currency.symbol,
        currencyDigits: currency.digits,
      },
      update: {
        currencyCode: currency.code,
        currencySymbol: currency.symbol,
        currencyDigits: currency.digits,
      },
    });
    await tx.auditLog.create({ data: { actorId: access.userId, action: "UPDATE_CURRENCY", entity: "AppSettings", entityId: "main", details: { currencyCode: saved.currencyCode } } });
    return saved;
  });

  return NextResponse.json({
    currencyCode: settings.currencyCode,
    currencySymbol: settings.currencySymbol,
    currencyDigits: settings.currencyDigits,
  });
}
