import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// Better Auth's Prisma adapter needs a stable PrismaClient instance at module
// initialization. Use the Neon pooled connection URL stored as a Worker secret.
// During Next's build phase only, use a non-routable placeholder so the client
// can be initialized without exposing a database credential to build logs.
const connectionString =
  process.env.DATABASE_URL ??
  (process.env.NEXT_PHASE === 'phase-production-build'
    ? 'postgresql://build:build@127.0.0.1:5432/build?sslmode=disable'
    : undefined);

if (!connectionString) {
  throw new Error('DATABASE_URL must be configured for this runtime.');
}

const adapter = new PrismaPg({ connectionString, maxUses: 1 });

export const prisma =
  globalForPrisma.prisma ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
