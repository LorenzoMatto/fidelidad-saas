import { SignJWT, jwtVerify } from 'jose';

export type Kind = 'staff' | 'customer';
const key = () => {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET debe tener al menos 32 caracteres');
  return new TextEncoder().encode(s);
};
export const cookieName = (k: Kind) => (process.env.NODE_ENV === 'production' ? `__Host-${k}_session` : `${k}_session`);

export async function signSession(kind: Kind, sid: string, expiresAt: Date) {
  return new SignJWT({ sid, kind }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(Math.floor(expiresAt.getTime() / 1000)).sign(key());
}
/** Solo verifica firma y expiración (apto para Edge). La vigencia real se valida contra la base en el servidor. */
export async function verifySession(kind: Kind, token: string | undefined): Promise<{ sid: string } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ['HS256'] });
    return payload.kind === kind && typeof payload.sid === 'string' ? { sid: payload.sid } : null;
  } catch { return null; }
}
