import { getCloudflareContext } from '@opennextjs/cloudflare';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { cache } from 'react';

/**
 * Create a request-scoped Prisma client. Cloudflare Workers should not reuse
 * a PostgreSQL socket across requests; Hyperdrive provides connection pooling.
 */
const getPrismaClient = cache(() => {
  let connectionString: string | undefined;

  try {
    const { env } = getCloudflareContext();
    const cloudflareEnv = env as unknown as {
      HYPERDRIVE?: { connectionString: string };
    };
    connectionString = cloudflareEnv.HYPERDRIVE?.connectionString;
  } catch {
    // Local Next.js / CI may not have Cloudflare bindings available.
    connectionString = process.env.DATABASE_URL;
  }

  if (!connectionString) {
    throw new Error('A PostgreSQL connection must be configured for this runtime.');
  }

  const adapter = new PrismaPg({ connectionString, maxUses: 1 });
  return new PrismaClient({ adapter });
});

// Keep the existing Prisma call sites unchanged while resolving the client
// only when a query is made inside a request context.
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = getPrismaClient();
    const value = Reflect.get(client, property, client) as unknown;
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
