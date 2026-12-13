import { cookies } from 'next/headers';
import { HttpError, forbidden, unauthorized } from './errors';
import { getPool } from './db';
import { cookieName, signSession, verifySession, type Kind } from './jwt';
import { validateSession, type Auth } from './auth-service';

export async function setSessionCookie(kind: Kind, sid: string, expiresAt: Date) {
  (await cookies()).set(cookieName(kind), await signSession(kind, sid, expiresAt), {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', expires: expiresAt,
  });
}
export async function clearSessionCookie(kind: Kind) { (await cookies()).delete(cookieName(kind)); }

export async function getAuth(kind: Kind): Promise<Auth | null> {
  const token = (await cookies()).get(cookieName(kind))?.value;
  const v = await verifySession(kind, token);
  return v ? validateSession(getPool(), v.sid) : null;
}

type StaffRole = 'SUPER_ADMIN' | 'OWNER' | 'CASHIER';
export async function requireStaff(roles: StaffRole[] = ['SUPER_ADMIN', 'OWNER', 'CASHIER']): Promise<Auth> {
  const a = await getAuth('staff');
  if (!a || a.kind === 'CUSTOMER') throw unauthorized();
  if (a.kind === 'NO_SHOP') throw new HttpError(409, 'COMERCIO_NO_SELECCIONADO', 'Elegí un comercio para continuar');
  if (!roles.includes(a.kind)) throw forbidden();
  return a;
}
export async function requireCustomer(): Promise<Auth> {
  const a = await getAuth('customer');
  if (!a || a.kind !== 'CUSTOMER') throw unauthorized();
  return a;
}
