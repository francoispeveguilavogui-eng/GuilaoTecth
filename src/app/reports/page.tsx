import AppNavigation from '@/components/app-navigation';
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import ReportsClient from "./reports-client";

export default async function ReportsPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { role: true, isActive: true, banned: true, banExpires: true } });
  const banIsActive = Boolean(user?.banned && (!user.banExpires || user.banExpires.getTime() > Date.now()));
  if (!user || !user.isActive || banIsActive || !["OWNER","ADMIN","ACCOUNTANT"].includes(user.role)) redirect("/");
  return <AppNavigation><ReportsClient /></AppNavigation>;
}
