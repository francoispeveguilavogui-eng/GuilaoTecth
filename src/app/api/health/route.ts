import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export async function GET() {
  let database: 'connected' | 'unavailable' = 'unavailable';
  try {
    await prisma.$queryRaw`SELECT 1`;
    database = 'connected';
  } catch (error) {
    // Keep the health response free of connection details and secrets.
    // Log only the error class/message so the preview failure can be diagnosed.
    console.error('[health] Database check failed', {
      name: error instanceof Error ? error.name : 'UnknownError',
      message: error instanceof Error ? error.message : 'Non-Error exception',
    });
  }
  return NextResponse.json(
    { app: 'GuilaoTecth', status: 'ok', database },
    { status: database === 'connected' ? 200 : 503 },
  );
}
