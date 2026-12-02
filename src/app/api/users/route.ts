import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { requireRole, type AppRole } from "@/lib/require-role";

const admins: AppRole[] = ["OWNER", "ADMIN"];
const staffRoles: AppRole[] = ["ADMIN", "PHARMACIST", "CASHIER", "STOCK_MANAGER", "ACCOUNTANT"];

export async function GET() {
  const access = await requireRole(admins);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, fullName: true, email: true, role: true, isActive: true, createdAt: true },
  });
  return NextResponse.json(users);
}

export async function POST(request: Request) {
  const access = await requireRole(admins);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const fullName = typeof body.fullName === "string" ? body.fullName.trim().slice(0, 120) : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
  const password = typeof body.password === "string" ? body.password : "";
  const role = typeof body.role === "string" ? body.role : "";
  const allowedRoles = access.role === "OWNER" ? [...staffRoles, "OWNER"] : staffRoles;
  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 128 || !allowedRoles.includes(role as AppRole)) {
    return NextResponse.json({ error: "Nom, e-mail, mot de passe de 12 caractères minimum et rôle valide requis." }, { status: 400 });
  }
  try {
    // Create with Better Auth's default staff role. Role assignment is done
    // only after our server-side actor/target policy has validated it.
    const created = await auth.api.createUser({
      body: { email, password, name: fullName },
      headers: await headers(),
    });
    const userId = created.user.id;
    await prisma.$transaction(async tx => {
      await tx.user.update({ where: { id: userId }, data: { isActive: true, role } });
      await tx.auditLog.create({ data: { actorId: access.userId, action: "USER_CREATED", entity: "User", entityId: userId, details: { email, role } } });
    });
    return NextResponse.json({ id: userId, fullName, email, role, isActive: true }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Cette adresse e-mail est déjà utilisée." }, { status: 409 });
    }
    return NextResponse.json({ error: "Création du compte impossible. Vérifiez la configuration d’authentification." }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const access = await requireRole(admins);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  let body: { userId?: unknown; role?: unknown; isActive?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  const userId = typeof body.userId === "string" ? body.userId : "";
  if (!userId || (body.role === undefined && body.isActive === undefined)) {
    return NextResponse.json({ error: "Utilisateur et changement requis." }, { status: 400 });
  }
  if (body.isActive !== undefined && typeof body.isActive !== "boolean") {
    return NextResponse.json({ error: "État du compte invalide." }, { status: 400 });
  }
  if (userId === access.userId && body.isActive === false) {
    return NextResponse.json({ error: "Vous ne pouvez pas désactiver votre propre compte." }, { status: 400 });
  }
  if (body.role !== undefined) {
    const allowedRoles = access.role === "OWNER" ? [...staffRoles, "OWNER"] : staffRoles;
    if (typeof body.role !== "string" || !allowedRoles.includes(body.role as AppRole)) {
      return NextResponse.json({ error: "Rôle invalide ou non autorisé." }, { status: 403 });
    }
  }
  try {
    const updated = await prisma.$transaction(async tx => {
      const target = await tx.user.findUnique({ where: { id: userId }, select: { role: true, isActive: true } });
      if (!target) throw new Error("USER_NOT_FOUND");
      // Only an OWNER may modify another OWNER, including activation state.
      if (target.role === "OWNER" && access.role !== "OWNER") throw new Error("OWNER_PROTECTED");
      // Defense in depth: an ADMIN must never promote a staff account to OWNER.
      if (body.role === "OWNER" && access.role !== "OWNER") throw new Error("OWNER_ROLE_FORBIDDEN");
      const removesOwner = target.role === "OWNER" &&
        (body.isActive === false || (typeof body.role === "string" && body.role !== "OWNER"));
      if (removesOwner && target.isActive) {
        const activeOwners = await tx.user.count({ where: { role: "OWNER", isActive: true } });
        if (activeOwners <= 1) throw new Error("LAST_ACTIVE_OWNER");
      }

      const user = await tx.user.update({
        where: { id: userId },
        data: {
          ...(typeof body.role === "string" ? { role: body.role } : {}),
          ...(typeof body.isActive === "boolean" ? { isActive: body.isActive } : {}),
        },
        select: { id: true, fullName: true, email: true, role: true, isActive: true },
      });
      if (body.isActive === false || body.role !== undefined) await tx.session.deleteMany({ where: { userId } });
      await tx.auditLog.create({
        data: {
          actorId: access.userId,
          action: body.isActive === false ? "USER_DISABLED" : body.isActive === true ? "USER_ENABLED" : "USER_ROLE_CHANGED",
          entity: "User",
          entityId: userId,
          details: { role: user.role, isActive: user.isActive },
        },
      });
      return user;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 10000 });
    return NextResponse.json(updated);
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "USER_NOT_FOUND") return NextResponse.json({ error: "Utilisateur introuvable." }, { status: 404 });
    if (code === "OWNER_PROTECTED" || code === "OWNER_ROLE_FORBIDDEN") return NextResponse.json({ error: "Seul un propriétaire peut gérer les comptes OWNER." }, { status: 403 });
    if (code === "LAST_ACTIVE_OWNER") return NextResponse.json({ error: "Impossible de retirer le dernier propriétaire actif." }, { status: 409 });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "Modification simultanée des comptes. Réessayez." }, { status: 409 });
    }
    throw error;
  }
}
