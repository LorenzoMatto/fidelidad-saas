import Link from 'next/link';
import { getAuth } from '@/lib/guards';
import { getPool, withContext } from '@/lib/db';
import { shopHeader } from '@/lib/shop-queries';
import { fmtDate, STATUS_LABEL } from '@/lib/format';
import LogoutButton from '@/components/LogoutButton';

export const dynamic = 'force-dynamic';

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const a = await getAuth('staff');
  if (!a || a.kind === 'NO_SHOP' || a.kind === 'SUPER_ADMIN' || a.kind === 'CUSTOMER') return <>{children}</>; // las páginas redirigen o piden elegir comercio
  const shop = await withContext(getPool(), a.ctx, shopHeader);
  const nav = a.kind === 'OWNER'
    ? [['/panel', 'Resumen'], ['/panel/caja', 'Caja'], ['/panel/clientes', 'Clientes'], ['/panel/programa', 'Programa'], ['/panel/qr', 'Código QR'], ['/panel/equipo', 'Equipo']]
    : [['/panel', 'Resumen'], ['/panel/caja', 'Caja'], ['/panel/clientes', 'Clientes']];
  return (
    <div className="min-h-screen bg-stone-50">
      <header className="border-b border-stone-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0"><p className="truncate font-bold text-slate-900">{shop?.name ?? 'Mi comercio'}</p><p className="text-xs text-slate-500">{a.kind === 'OWNER' ? 'Dueño' : 'Cajero'}</p></div>
          <LogoutButton kind="staff" to="/staff/login" />
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-3 pb-2">
          {nav.map(([href, label]) => <Link key={href} href={href} className="whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium text-slate-700 hover:bg-teal-50 hover:text-teal-800">{label}</Link>)}
        </nav>
      </header>
      {shop && !shop.writable && (
        <div role="alert" className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-center text-sm text-amber-900 print:hidden">
          Tu cuenta está <b>{STATUS_LABEL[shop.status]?.toLowerCase()}</b>{shop.access_until ? ` (acceso hasta ${fmtDate(shop.access_until)})` : ''}. Podés consultar tu información, pero no entregar sellos ni modificar nada hasta regularizarla.
        </div>
      )}
      <main className="mx-auto max-w-5xl px-3 py-5 sm:px-6 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}
