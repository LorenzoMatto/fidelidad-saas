import { NextResponse } from 'next/server';
import { route } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { recentActivity } from '@/lib/stamp-service';

export const GET = route(async () => {
  const a = await requireStaff(['OWNER', 'CASHIER']);
  const rows = await withContext(getPool(), a.ctx, (c) => recentActivity(c, 5));
  return NextResponse.json({ recent: rows }, { headers: { 'Cache-Control': 'no-store' } });
});
