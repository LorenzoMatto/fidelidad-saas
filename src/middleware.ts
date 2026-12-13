import { NextResponse, type NextRequest } from 'next/server';
import { cookieName, verifySession } from '@/lib/jwt';
import { isSameOrigin } from '@/lib/csrf';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Anti-CSRF: las mutaciones de la API solo se aceptan desde el mismo origen.
  if (pathname.startsWith('/api/') && MUTATING.has(req.method)) {
    const sameOrigin = isSameOrigin({ origin: req.headers.get('origin'), host: req.headers.get('host'), secFetchSite: req.headers.get('sec-fetch-site') });
    if (!sameOrigin) return NextResponse.json({ error: 'ORIGEN_INVALIDO', message: 'Solicitud rechazada' }, { status: 403 });
  }

  // Protección de rutas (primer filtro; la validación real contra la base ocurre en el servidor).
  const needsStaff = pathname.startsWith('/admin') || pathname.startsWith('/panel');
  const needsCustomer = pathname.startsWith('/cuenta');
  if (needsStaff && !(await verifySession('staff', req.cookies.get(cookieName('staff'))?.value))) {
    return NextResponse.redirect(new URL('/staff/login', req.url));
  }
  if (needsCustomer && !(await verifySession('customer', req.cookies.get(cookieName('customer'))?.value))) {
    return NextResponse.redirect(new URL('/ingresar', req.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ['/api/:path*', '/admin/:path*', '/panel/:path*', '/cuenta/:path*'] };
