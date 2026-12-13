'use client';
import { useRouter } from 'next/navigation';
import { post } from './api-client';

export default function LogoutButton({ kind, to }: { kind: 'staff' | 'customer'; to: string }) {
  const router = useRouter();
  return (
    <button className="text-sm font-medium text-slate-600 underline" onClick={async () => { await post('/api/auth/logout', { kind }); router.replace(to); router.refresh(); }}>
      Cerrar sesión
    </button>
  );
}
