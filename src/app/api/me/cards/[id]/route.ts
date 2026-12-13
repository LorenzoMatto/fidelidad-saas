import { NextResponse } from 'next/server';
import { route, uuidParam } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireCustomer } from '@/lib/guards';
import { cardView } from '@/lib/customer-queries';
import { HttpError } from '@/lib/errors';

export const GET = route<{ id: string }>(async (_req, { params }) => {
  const a = await requireCustomer();
  const id = await uuidParam(params, 'TARJETA_NO_ENCONTRADA');
  const v = await withContext(getPool(), a.ctx, (c) => cardView(c, id)); // RLS: solo tarjetas propias
  if (!v) throw new HttpError(404, 'TARJETA_NO_ENCONTRADA', 'Tarjeta no encontrada');
  return NextResponse.json(v, { headers: { 'Cache-Control': 'no-store' } });
});
