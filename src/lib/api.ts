import { NextResponse } from 'next/server';
import { ZodError, z, type ZodType } from 'zod';
import { HttpError } from './errors';

z.config(z.locales.es()); // mensajes de validación en español

export function clientIp(req: Request) {
  return req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
}
export async function readJson<S extends ZodType>(req: Request, schema: S): Promise<z.output<S>> {
  if (!req.headers.get('content-type')?.includes('application/json')) throw new HttpError(415, 'TIPO_INVALIDO', 'Se esperaba JSON');
  const body = await req.json().catch(() => { throw new HttpError(400, 'JSON_INVALIDO', 'Cuerpo inválido'); });
  return schema.parse(body);
}
export function route<P = Record<string, never>>(handler: (req: Request, ctx: { params: Promise<P> }) => Promise<Response | object>) {
  return async (req: Request, ctx: { params: Promise<P> }) => {
    try {
      const r = await handler(req, ctx);
      return r instanceof Response ? r : NextResponse.json(r);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.code, message: e.message }, { status: e.status });
      if (e instanceof ZodError) return NextResponse.json({ error: 'DATOS_INVALIDOS', message: e.issues[0]?.message ?? 'Datos inválidos'}, { status: 400 });
      const pg = e as { code?: string; message?: string };
      if (pg?.code === '53400') return NextResponse.json({ error: 'LIMITE_PLAN', message: pg.message }, { status: 403 });
      if (pg?.code === '42501') return NextResponse.json({ error: 'SIN_PERMISO', message: 'No tenés permiso para esta acción, o tu comercio no está activo.' }, { status: 403 });
      if (pg?.code === '23514' && pg.message && !/violates/.test(pg.message)) return NextResponse.json({ error: 'REGLA_NEGOCIO', message: pg.message }, { status: 409 });
      if (pg?.code === '23505') return NextResponse.json({ error: 'DUPLICADO', message: 'Ese registro ya existe.' }, { status: 409 });
      console.error(e);
      return NextResponse.json({ error: 'ERROR_INTERNO', message: 'Ocurrió un error inesperado' }, { status: 500 });
    }
  };
}

export async function uuidParam(params: Promise<{ id: string }>, code = 'NO_ENCONTRADO'): Promise<string> {
  const r = z.string().uuid().safeParse((await params).id);
  if (!r.success) throw new HttpError(404, code, 'No encontrado');
  return r.data;
}
