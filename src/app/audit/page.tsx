import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import AppNavigation from "@/components/app-navigation";
import AuditClient from "./audit-client";

export default async function AuditPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { role: true, isActive: true, banned: true, banExpires: true } });
  const banIsActive = Boolean(user?.banned && (!user.banExpires || user.banExpires.getTime() > Date.now()));
  if (!user || !user.isActive || banIsActive || !["OWNER","ADMIN"].includes(user.role)) redirect("/");
  return <AppNavigation><AuditClient /></AppNavigation>;
}
