import { getCloudflareContext } from "@opennextjs/cloudflare";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

type CloudflareEnvWithHyperdrive = {
  HYPERDRIVE?: { connectionString: string };
};

type RequestContext = { ctx?: object; env?: CloudflareEnvWithHyperdrive };

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaByRequest?: WeakMap<object, PrismaClient>;
};

const prismaByRequest =
  globalForPrisma.prismaByRequest ?? new WeakMap<object, PrismaClient>();
globalForPrisma.prismaByRequest = prismaByRequest;

function createPrisma(connectionString: string) {
  const adapter = new PrismaPg({ connectionString, maxUses: 1 });
  return new PrismaClient({ adapter });
}

function getPrismaForCurrentRequest(): PrismaClient {
  let cloudflareContext: RequestContext | undefined;
  try {
    cloudflareContext = getCloudflareContext() as unknown as RequestContext;
  } catch {
    // Local Next.js tooling and build-time imports may not have a Worker context.
  }

  const requestContext = cloudflareContext?.ctx;
  const hyperdriveUrl = cloudflareContext?.env?.HYPERDRIVE?.connectionString;
  const connectionString =
    hyperdriveUrl ??
    process.env.DATABASE_URL ??
    (process.env.NEXT_PHASE === "phase-production-build"
      ? "postgresql://build:build@127.0.0.1:5432/build?sslmode=disable"
      : undefined);

  if (!connectionString) {
    throw new Error(
      "Database connection is not configured: bind HYPERDRIVE or set DATABASE_URL.",
    );
  }

  // Cloudflare Workers must not reuse a Node PostgreSQL pool across requests.
  // Cache only for this request's ExecutionContext; Hyperdrive pools upstream.
  if (requestContext) {
    const existing = prismaByRequest.get(requestContext);
    if (existing) return existing;
    const client = createPrisma(connectionString);
    prismaByRequest.set(requestContext, client);
    return client;
  }

  // Local development fallback. Production Worker requests always use requestContext.
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = createPrisma(connectionString);
  }
  return globalForPrisma.prisma;
}

// Keep the existing Prisma API used throughout the app, but resolve the client
// lazily so Cloudflare bindings are read inside the incoming request context.
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, property) {
    if (property === "then") return undefined;
    const client = getPrismaForCurrentRequest();
    const value = Reflect.get(client, property, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
