'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/components/api-client';
import { Shell, Card, inputCls, btnCls } from '@/components/ui';

export default function StaffLogin() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const r = await post('/api/auth/staff/login', { email, password });
      router.replace(r.role === 'SUPER_ADMIN' ? '/admin' : '/panel');
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Shell title="Ingreso de comercios">
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <input className={inputCls} type="email" placeholder="Email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className={inputCls} type="password" placeholder="Contraseña" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <button className={btnCls} disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar'}</button>
        </form>
      </Card>
    </Shell>
  );
}
