import { z } from 'zod';

/** Normaliza celulares de Paraguay a 5959XXXXXXXX. Acepta 0981123456, 981123456, +595 981 123 456. */
export function normalizePhone(raw: string): string | null {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '595' + d.slice(1);
  else if (d.length === 9 && d.startsWith('9')) d = '595' + d;
  return /^5959\d{8}$/.test(d) ? d : null;
}

const phone = z.string().trim().transform((v, ctx) => {
  const n = normalizePhone(v);
  if (!n) { ctx.addIssue({ code: 'custom', message: 'Número de celular inválido' }); return z.NEVER; }
  return n;
});

export const pinSchema = z.string().regex(/^\d{4,6}$/, 'El PIN debe tener de 4 a 6 números').refine(
  (p) => !/^(\d)\1+$/.test(p) && !'0123456789012'.includes(p) && !'9876543210987'.includes(p),
  'Elegí un PIN menos obvio',
);

export const staffLoginSchema = z.object({ email: z.string().trim().email().max(200), password: z.string().min(1).max(200) });
export const selectShopSchema = z.object({ shopId: z.string().uuid() });
export const customerRegisterSchema = z.object({
  name: z.string().trim().min(2).max(100), phone, pin: pinSchema, shopCode: z.string().trim().min(4).max(64).optional(),
});
export const customerLoginSchema = z.object({ phone, pin: z.string().regex(/^\d{4,6}$/) , shopCode: z.string().trim().min(4).max(64).optional() });
export const joinSchema = z.object({ shopCode: z.string().trim().min(4).max(64) });

export const profileSchema = z.object({ name: z.string().trim().min(2, 'El nombre es muy corto').max(100) });
export const changePinSchema = z.object({ currentPin: z.string().regex(/^\d{4,6}$/, 'PIN actual inválido'), newPin: pinSchema });
