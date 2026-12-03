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
  if (currency.code !== "GNF") {
    return NextResponse.json({ error: "Le GNF est la devise de référence fixe. Activez les autres devises dans Paramètres > Devises." }, { status: 400 });
  }

  let settings;
  try {
    settings = await prisma.$transaction(async tx => {
      // The same row lock is acquired by first-product creation. This closes
      // the race where currency could change just as catalogue prices were added.
      const locked = await tx.$queryRaw<Array<{ id: string; currencyCode: string }>>`SELECT "id", "currencyCode" FROM "AppSettings" WHERE "id" = 'main' FOR UPDATE`;
      if (!locked.length) throw new Error("APP_SETTINGS_MISSING");

      if (locked[0].currencyCode !== currency.code) {
        const [productCount, saleCount, purchaseCount] = await Promise.all([
          tx.product.count(),
          tx.sale.count(),
          tx.purchase.count(),
        ]);
        if (productCount > 0 || saleCount > 0 || purchaseCount > 0) {
          throw new Error("CURRENCY_LOCKED");
        }
      }

      const saved = await tx.appSettings.update({
        where: { id: "main" },
        data: {
          currencyCode: currency.code,
          currencySymbol: currency.symbol,
          currencyDigits: currency.digits,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: access.userId,
          action: "UPDATE_CURRENCY",
          entity: "AppSettings",
          entityId: "main",
          details: { currencyCode: saved.currencyCode },
        },
      });
      return saved;
    }, { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "CURRENCY_LOCKED") {
      return NextResponse.json({
        error: "La monnaie est verrouillée après la création du catalogue ou d’une opération financière, car les prix existants ne sont pas convertis automatiquement.",
      }, { status: 409 });
    }
    if (code === "APP_SETTINGS_MISSING") {
      return NextResponse.json({ error: "Paramètres introuvables." }, { status: 503 });
    }
    if (error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === "P2034") {
      return NextResponse.json({ error: "Modification concurrente des paramètres. Réessayez." }, { status: 409 });
    }
    throw error;
  }

  return NextResponse.json({
    currencyCode: settings.currencyCode,
    currencySymbol: settings.currencySymbol,
    currencyDigits: settings.currencyDigits,
  });
}
