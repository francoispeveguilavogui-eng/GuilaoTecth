import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['@prisma/client', '.prisma/client', 'pg'],
};

export default nextConfig;

// Cloudflare binding emulation is only needed by the local Next.js dev server.
// Do not initialize it during production builds or CI.
if (process.env.NODE_ENV === 'development') {
  const { initOpenNextCloudflareForDev } = await import('@opennextjs/cloudflare');
  initOpenNextCloudflareForDev();
}
