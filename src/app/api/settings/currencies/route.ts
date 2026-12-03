import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/require-admin";
import { requireRole, type AppRole } from "@/lib/require-role";

const staff: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "CASHIER", "STOCK_MANAGER", "ACCOUNTANT"];
const supported = [
  { code: "GNF", label: "Franc guinéen", symbol: "FG", digits: 0 },
  { code: "USD", label: "Dollar américain", symbol: "$", digits: 2 },
  { code: "EUR", label: "Euro", symbol: "€", digits: 2 },
  { code: "XOF", label: "Franc CFA BCEAO", symbol: "CFA", digits: 0 },
  { code: "XAF", label: "Franc CFA BEAC", symbol: "FCFA", digits: 0 },
] as const;


type NormalizedCurrency = (typeof supported)[number] & { enabled: boolean; rateToBase: number };
export async function GET() {
  const access = await requireRole(staff);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const rows = await prisma.currencyConfig.findMany({ orderBy: { code: "asc" } });
  return NextResponse.json(rows.map(row => ({
    code: row.code, label: row.label, symbol: row.symbol, digits: row.digits,
    enabled: row.enabled, rateToBase: row.rateToBase.toString(), updatedAt: row.updatedAt,
  })));
}

export async function PATCH(request: Request) {
  const access = await requireAdmin();
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || !("currencies" in body) || !Array.isArray((body as { currencies?: unknown }).currencies)) {
    return NextResponse.json({ error: "Liste des devises requise." }, { status: 400 });
  }
  const entries = (body as { currencies: Array<{ code?: unknown; enabled?: unknown; rateToBase?: unknown }> }).currencies;
  if (entries.length !== supported.length) return NextResponse.json({ error: "La configuration doit contenir les cinq devises prises en charge." }, { status: 400 });
  const normalized: NormalizedCurrency[] = [];
  for (const item of entries) {
    if (typeof item.code !== "string" || typeof item.enabled !== "boolean" || typeof item.rateToBase !== "number" || !Number.isFinite(item.rateToBase) || item.rateToBase <= 0 || item.rateToBase > 1_000_000_000) {
      return NextResponse.json({ error: "Chaque devise doit avoir un état et un taux strictement positif valides." }, { status: 400 });
    }
    const meta = supported.find(currency => currency.code === item.code);
    if (!meta || normalized.some(currency => currency.code === item.code)) return NextResponse.json({ error: "Code de devise inconnu ou dupliqué." }, { status: 400 });
    if (item.code === "GNF" && (!item.enabled || item.rateToBase !== 1)) return NextResponse.json({ error: "Le GNF doit rester activé avec un taux de référence égal à 1." }, { status: 400 });
    normalized.push({ ...meta, enabled: item.enabled, rateToBase: item.code === "GNF" ? 1 : item.rateToBase });
  }
  if (!normalized.some(currency => currency.code === "GNF")) return NextResponse.json({ error: "Le GNF est obligatoire comme devise de référence." }, { status: 400 });

  try {
    const saved = await prisma.$transaction(async tx => {
      for (const currency of normalized) {
        await tx.currencyConfig.upsert({
          where: { code: currency.code },
          create: { ...currency, rateToBase: new Prisma.Decimal(currency.rateToBase) },
          update: { enabled: currency.enabled, rateToBase: new Prisma.Decimal(currency.rateToBase) },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: access.userId, action: "UPDATE_CURRENCY_RATES", entity: "CurrencyConfig",
          details: { currencies: normalized.map(currency => ({ code: currency.code, enabled: currency.enabled, rateToBase: currency.rateToBase })) },
        },
      });
      return tx.currencyConfig.findMany({ orderBy: { code: "asc" } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json(saved.map(row => ({
      code: row.code, label: row.label, symbol: row.symbol, digits: row.digits,
      enabled: row.enabled, rateToBase: row.rateToBase.toString(), updatedAt: row.updatedAt,
    })));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "Modification simultanée détectée. Réessayez." }, { status: 409 });
    }
    throw error;
  }
}
