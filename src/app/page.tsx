import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import DashboardClient from "./dashboard-client";

export default async function Home() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { fullName: true, role: true, isActive: true, banned: true, banExpires: true },
  });

  const banIsActive = Boolean(
    user?.banned && (!user.banExpires || user.banExpires.getTime() > Date.now()),
  );

  if (!user || !user.isActive || banIsActive) {
    redirect("/login?error=account-disabled");
  }

  return <DashboardClient userName={user.fullName} role={user.role} />;
}
