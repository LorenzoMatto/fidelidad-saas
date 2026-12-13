'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/components/api-client';
import { Shell, Card, inputCls, btnCls } from '@/components/ui';

export default function Ingresar() {
  const router = useRouter();
  const [f, setF] = useState({ phone: '', pin: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try { await post('/api/auth/customer/login', f); router.replace('/cuenta'); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Shell title="Ingresá a tus tarjetas">
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <input className={inputCls} placeholder="Celular (ej. 0981 123 456)" inputMode="tel" autoComplete="tel" required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          <input className={inputCls} placeholder="PIN" type="password" inputMode="numeric" pattern="\d{4,6}" autoComplete="current-password" required value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value })} />
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <button className={btnCls} disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar'}</button>
        </form>
      </Card>
      <p className="text-center text-sm text-slate-500">¿Todavía no tenés cuenta? Escaneá el QR de un comercio para crearla.</p>
      <p className="text-center text-sm"><Link href="/" className="underline">Volver al inicio</Link></p>
    </Shell>
  );
}
