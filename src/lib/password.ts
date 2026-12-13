import { hash, verify } from '@node-rs/argon2';

const OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1 }; // recomendación OWASP para argon2id
export const hashSecret = (s: string) => hash(s, OPTS);
export async function verifySecret(hashed: string, plain: string) {
  try { return await verify(hashed, plain); } catch { return false; }
}
// Hash señuelo: se verifica aunque el usuario no exista, para no revelar cuentas por tiempo de respuesta.
let dummy: Promise<string> | undefined;
export async function dummyVerify(plain: string) {
  dummy ??= hashSecret('señuelo-no-valido');
  await verifySecret(await dummy, plain);
}
