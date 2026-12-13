import QRCode from 'qrcode';
import { route } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { currentQr } from '@/lib/shop-queries';
import { appOrigin } from '@/lib/origin';
import { HttpError } from '@/lib/errors';

export const GET = route(async (req) => {
  const a = await requireStaff(['OWNER']);
  const format = new URL(req.url).searchParams.get('format') === 'svg' ? 'svg' : 'png';
  const qr = await withContext(getPool(), a.ctx, currentQr);
  if (!qr) throw new HttpError(404, 'QR_NO_ENCONTRADO', 'El comercio no tiene un QR activo');
  const url = `${await appOrigin()}/c/${qr.code}`;
  const headers = { 'Content-Disposition': `attachment; filename="qr-comercio.${format}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (format === 'svg') return new Response(await QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }), { headers: { ...headers, 'Content-Type': 'image/svg+xml' } });
  return new Response(new Uint8Array(await QRCode.toBuffer(url, { width: 1024, margin: 2, errorCorrectionLevel: 'M' })), { headers: { ...headers, 'Content-Type': 'image/png' } });
});
