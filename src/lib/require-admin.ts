import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

export type AdminCheck =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 403; message: string };

export async function requireAdmin(): Promise<AdminCheck> {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    return { ok: false, status: 401, message: "Connexion requise." };
  }

  // Re-read role and lifecycle state from the database on every privileged request.
  // Do not trust a role cached in the browser or in an old session.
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

  if (user.role !== "OWNER" && user.role !== "ADMIN") {
    return { ok: false, status: 403, message: "Droits administrateur requis." };
  }

  return { ok: true, userId: session.user.id };
}
