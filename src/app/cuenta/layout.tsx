import Link from 'next/link';
import { requireCustomerPage } from '@/lib/customer-auth';

export const dynamic = 'force-dynamic';

export default async function CuentaLayout({ children }: { children: React.ReactNode }) {
  await requireCustomerPage();
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-3">
          <Link href="/cuenta" className="font-bold tracking-tight">Mis tarjetas</Link>
          <Link href="/cuenta/perfil" className="text-sm font-medium text-slate-600 hover:underline">Mi perfil</Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-md px-4 py-5 pb-10">{children}</main>
    </div>
  );
}
