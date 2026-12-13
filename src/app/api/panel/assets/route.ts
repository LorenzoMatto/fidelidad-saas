import { route } from '@/lib/api';
import { getPool, withContext } from '@/lib/db';
import { requireStaff } from '@/lib/guards';
import { HttpError } from '@/lib/errors';
import { uploadAsset } from '@/lib/shop-service';

export const POST = route(async (req) => {
  const a = await requireStaff(['OWNER']);
  if (!req.headers.get('content-type')?.includes('multipart/form-data')) throw new HttpError(415, 'TIPO_INVALIDO', 'Se esperaba un archivo');
  const file = (await req.formData()).get('file');
  if (!(file instanceof File)) throw new HttpError(400, 'IMAGEN_INVALIDA', 'Falta el archivo');
  if (file.size > 512 * 1024) throw new HttpError(413, 'IMAGEN_GRANDE', 'La imagen supera los 500 KB. Reducila e intentá de nuevo.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  return withContext(getPool(), a.ctx, (c) => uploadAsset(c, { userId: a.userId!, shopId: a.shopId! }, bytes));
});
