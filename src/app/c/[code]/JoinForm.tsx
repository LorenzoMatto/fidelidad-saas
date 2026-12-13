'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/components/api-client';
import { Shell, Card, inputCls, btnCls } from '@/components/ui';

type Shop = { name: string; color: string; welcome: string | null; terms: string | null; total: number; writable: boolean };

export default function JoinForm({ code, shop }: { code: string; shop: Shop }) {
  const router = useRouter();
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [f, setF] = useState({ name: '', phone: '', pin: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const r = await post(`/api/auth/customer/${mode}`, mode === 'register' ? { ...f, shopCode: code } : { phone: f.phone, pin: f.pin, shopCode: code });
      router.replace(r.card ? `/cuenta/${r.card.cardId}` : '/cuenta');
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Shell>
      <div className="rounded-2xl p-6 text-white shadow-md" style={{ background: shop.color }}>
        <p className="text-sm opacity-80">Tarjeta de fidelidad</p>
        <h1 className="text-3xl font-bold">{shop.name}</h1>
        <p className="mt-2 text-sm opacity-90">{shop.welcome ?? `Juntá ${shop.total} sellos y ganá premios.`}</p>
      </div>
      <Card>
        {!shop.writable && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Este comercio no está recibiendo nuevos clientes por el momento.</p>}
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-sm font-semibold">
          {(['register', 'login'] as const).map((m) => (
            <button key={m} type="button" onClick={() => { setMode(m); setErr(''); }}
              className={`rounded-lg py-2 ${mode === m ? 'bg-white shadow-sm' : 'text-slate-500'}`}>{m === 'register' ? 'Crear cuenta' : 'Ya tengo cuenta'}</button>
          ))}
        </div>
        <form onSubmit={submit} className="flex flex-col gap-3">
          {mode === 'register' && <input className={inputCls} placeholder="Nombre completo" required minLength={2} value={f.name} onChange={set('name')} autoComplete="name" />}
          <input className={inputCls} placeholder="Celular (ej. 0981 123 456)" inputMode="tel" required value={f.phone} onChange={set('phone')} autoComplete="tel" />
          <input className={inputCls} placeholder="PIN de 4 a 6 números" inputMode="numeric" type="password" pattern="\d{4,6}" required value={f.pin} onChange={set('pin')} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <button className={btnCls} disabled={busy}>{busy ? 'Un momento…' : mode === 'register' ? 'Crear mi tarjeta' : 'Ingresar'}</button>
        </form>
        {shop.terms && <p className="mt-4 text-xs text-slate-500">{shop.terms}</p>}
      </Card>
    </Shell>
  );
}
