import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['@prisma/client', '.prisma/client', 'pg'],
};

export default nextConfig;

// Bindings emulation is only required by the local Next.js dev server.
if (process.env.NODE_ENV === 'development') {
  initOpenNextCloudflareForDev();
}
