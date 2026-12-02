import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

export type AppRole =
  | "OWNER"
  | "ADMIN"
  | "PHARMACIST"
  | "CASHIER"
  | "STOCK_MANAGER"
  | "ACCOUNTANT";

export type RoleCheck =
  | { ok: true; userId: string; role: AppRole }
  | { ok: false; status: 401 | 403; message: string };

export async function requireRole(allowed: readonly AppRole[]): Promise<RoleCheck> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return { ok: false, status: 401, message: "Connexion requise." };

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true, isActive: true, banned: true, banExpires: true },
  });

  const banIsActive = Boolean(
    user?.banned && (!user.banExpires || user.banExpires.getTime() > Date.now()),
  );

  if (!user || !user.isActive || banIsActive) {
    return { ok: false, status: 403, message: "Compte désactivé ou suspendu." };
  }

  if (!allowed.includes(user.role as AppRole)) {
    return { ok: false, status: 403, message: "Permissions insuffisantes." };
  }

  return { ok: true, userId: session.user.id, role: user.role as AppRole };
}
