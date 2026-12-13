import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify, errors } from 'jose';
import { HttpError } from './errors';

export const QR_TTL_SECONDS = 180;
const key = () => {
  const s = process.env.QR_SECRET ?? process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('Falta QR_SECRET o SESSION_SECRET (mínimo 32 caracteres)');
  return new Uint8Array(createHash('sha256').update('qr-token:' + s).digest()); // clave distinta a la de las sesiones
};

export type QrClaims = { cardId: string; shopId: string; jti: string; exp: number };

/** QR dinámico de la tarjeta: firmado, de corta vida y con identificador único (jti). */
export async function signQrToken(a: { cardId: string; shopId: string }, ttlSeconds = QR_TTL_SECONDS) {
  const jti = randomBytes(12).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const token = await new SignJWT({ shop: a.shopId }).setProtectedHeader({ alg: 'HS256' })
    .setSubject(a.cardId).setJti(jti).setIssuer('fid').setAudience('stamp').setExpirationTime(exp).sign(key());
  return { token, expiresAt: new Date(exp * 1000) };
}

export async function verifyQrToken(token: string): Promise<QrClaims> {
  try {
    const { payload } = await jwtVerify(token.trim(), key(), { algorithms: ['HS256'], issuer: 'fid', audience: 'stamp' });
    if (typeof payload.sub !== 'string' || typeof payload.shop !== 'string' || typeof payload.jti !== 'string' || typeof payload.exp !== 'number') throw new Error('claims');
    return { cardId: payload.sub, shopId: payload.shop, jti: payload.jti, exp: payload.exp };
  } catch (e) {
    if (e instanceof errors.JWTExpired) throw new HttpError(410, 'QR_EXPIRADO', 'El QR del cliente venció. Pedile que lo actualice (se renueva solo en su pantalla).');
    throw new HttpError(400, 'QR_INVALIDO', 'Ese código no es una tarjeta válida');
  }
}
