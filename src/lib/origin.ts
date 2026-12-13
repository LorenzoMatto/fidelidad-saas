import { headers } from 'next/headers';

/** URL pública de la app. Preferí fijar NEXT_PUBLIC_APP_URL en producción para que los QR no dependan de la cabecera Host. */
export async function appOrigin(): Promise<string> {
  const fixed = process.env.NEXT_PUBLIC_APP_URL;
  if (fixed) return fixed.replace(/\/$/, '');
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}
