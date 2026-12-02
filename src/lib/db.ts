import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const connectionString = process.env.DATABASE_URL;
const adapter = connectionString ? new PrismaNeon({ connectionString }) : undefined;

if (process.env.NODE_ENV === 'production' && !connectionString) {
  throw new Error('DATABASE_URL must be configured for the production runtime.');
}

export const prisma =
  globalForPrisma.prisma ?? new PrismaClient(adapter ? { adapter } : {});

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
