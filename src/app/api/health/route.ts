import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export async function GET() {
  let database: 'connected' | 'unavailable' = 'unavailable';
  try {
    await prisma.$queryRaw`SELECT 1`;
    database = 'connected';
  } catch {
    // Do not return connection details or secrets from a health endpoint.
  }
  return NextResponse.json({ app: 'GuilaoTecth', status: 'ok', database }, { status: database === 'connected' ? 200 : 503 });
}
