import { getPool, withContext } from '@/lib/db';
import { uuidParam } from '@/lib/api';

// Público a propósito: logos e imágenes de tarjetas se muestran a clientes. Los ids no se pueden adivinar.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  let id: string;
  try { id = await uuidParam(params); } catch { return new Response('No encontrado', { status: 404 }); }
  const r = await withContext(getPool(), { kind: 'ANON' }, async (c) => (await c.query<{ mime: string; bytes: Buffer }>('SELECT mime, bytes FROM public_asset($1)', [id])).rows[0]);
  if (!r) return new Response('No encontrado', { status: 404 });
  return new Response(new Uint8Array(r.bytes), { headers: {
    'Content-Type': r.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'",
  } });
}
