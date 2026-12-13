import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuth } from '@/lib/guards';
import LogoutButton from '@/components/LogoutButton';

export const dynamic = 'force-dynamic';

const NAV = [
  { href: '/admin', label: 'Resumen' },
  { href: '/admin/comercios', label: 'Comercios' },
  { href: '/admin/planes', label: 'Planes' },
  { href: '/admin/auditoria', label: 'Auditoría' },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const a = await getAuth('staff');
  if (!a || a.kind !== 'SUPER_ADMIN') redirect('/staff/login');
  return (
    <div className="min-h-screen bg-slate-100 lg:flex">
      <aside className="bg-slate-900 text-slate-200 lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:shrink-0">
        <div className="flex items-center justify-between px-4 py-3 lg:block lg:py-6">
          <div><p className="text-xs uppercase tracking-widest text-indigo-300">Super Admin</p><p className="text-lg font-bold text-white">Fidelidad</p></div>
          <div className="lg:mt-8 lg:hidden"><LogoutButtonDark /></div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:pb-0">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium hover:bg-slate-800 hover:text-white">{n.label}</Link>
          ))}
        </nav>
        <div className="hidden px-4 py-6 lg:block"><LogoutButtonDark /></div>
      </aside>
      <main className="mx-auto w-full max-w-5xl flex-1 px-3 py-5 sm:px-6 lg:py-8">{children}</main>
    </div>
  );
}
const LogoutButtonDark = () => <div className="text-slate-300 [&_button]:text-slate-300"><LogoutButton kind="staff" to="/staff/login" /></div>;
