import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const staff: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "CASHIER", "STOCK_MANAGER", "ACCOUNTANT"];
const managers: AppRole[] = ["OWNER", "ADMIN", "PHARMACIST", "STOCK_MANAGER"];

export async function GET() {
  const access = await requireRole(staff);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const categories = await prisma.category.findMany({ orderBy: { name: "asc" } });
  return NextResponse.json(categories);
}

export async function POST(request: Request) {
  const access = await requireRole(managers);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  let body: { name?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) return NextResponse.json({ error: "Nom de catégorie requis." }, { status: 400 });
  try {
    const category = await prisma.$transaction(async tx => {
      const created = await tx.category.create({ data: { name } });
      await tx.auditLog.create({ data: { actorId: access.userId, action: "CREATE", entity: "Category", entityId: created.id, details: { name: created.name } } });
      return created;
    });
    return NextResponse.json(category, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Cette catégorie existe déjà." }, { status: 409 });
    }
    throw error;
  }
}
