import { NextResponse } from 'next/server';
import { route, uuidParam } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireCustomer } from '@/lib/guards';
import { HttpError } from '@/lib/errors';
import { signQrToken } from '@/lib/qr-token';
import { assertNotLimited, recordFailure } from '@/lib/rate-limit';

// QR dinámico del cliente: firmado, de 3 minutos y con identificador único. Solo para tarjetas propias y activas.
export const GET = route<{ id: string }>(async (_req, { params }) => {
  const a = await requireCustomer();
  const cardId = await uuidParam(params, 'TARJETA_NO_ENCONTRADA');
  const card = await withContext(getPool(), a.ctx, async (c) =>
    (await c.query<{ shop_id: string; status: string; writable: boolean }>('SELECT shop_id, status::text AS status, shop_is_writable(shop_id) AS writable FROM cards WHERE id = $1', [cardId])).rows[0]);
  if (!card) throw new HttpError(404, 'TARJETA_NO_ENCONTRADA', 'Tarjeta no encontrada');
  if (card.status === 'BLOCKED') throw new HttpError(403, 'TARJETA_BLOQUEADA', 'Tu tarjeta está bloqueada. Consultá en el local.');
  if (!card.writable) throw new HttpError(403, 'COMERCIO_INACTIVO', 'Este comercio no está entregando sellos por el momento.');
  await assertNotLimited(getPool(), [{ bucket: `qr:${cardId}`, max: 60 }]);
  await recordFailure(getPool(), [`qr:${cardId}`]);
  const t = await signQrToken({ cardId, shopId: card.shop_id });
  return NextResponse.json({ token: t.token, expiresAt: t.expiresAt.toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
});
