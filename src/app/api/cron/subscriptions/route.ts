import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { runSweep } from '@/lib/sweep';

export const dynamic = 'force-dynamic';

const digest = (s: string) => createHash('sha256').update(s).digest();

// Lo invoca el cron de Vercel (GET con "Authorization: Bearer <CRON_SECRET>") una vez por día.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return NextResponse.json({ error: 'CRON_NO_CONFIGURADO' }, { status: 503 });
  const given = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!timingSafeEqual(digest(given), digest(secret))) return NextResponse.json({ error: 'NO_AUTORIZADO' }, { status: 401 });
  try { return NextResponse.json({ ok: true, ...(await runSweep(getPool(), { kind: 'SYSTEM' })) }); }
  catch (e) { console.error(e); return NextResponse.json({ error: 'ERROR_INTERNO' }, { status: 500 }); }
}
