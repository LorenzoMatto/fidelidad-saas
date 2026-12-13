'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/components/api-client';
import { Shell, Card, btnCls } from '@/components/ui';

export default function JoinExisting({ code, shop }: { code: string; shop: { name: string; color: string; welcome: string | null; terms: string | null; total: number; writable: boolean } }) {
  const router = useRouter(); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function join() {
    setBusy(true); setErr('');
    try { const r = await post('/api/me/join', { shopCode: code }); router.replace(`/cuenta/${r.cardId}`); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Shell>
      <div className="rounded-2xl p-6 text-white shadow-md" style={{ background: shop.color }}>
        <p className="text-sm opacity-80">Nueva tarjeta de fidelidad</p>
        <h1 className="text-3xl font-bold">{shop.name}</h1>
        <p className="mt-2 text-sm opacity-90">{shop.welcome ?? `Juntá ${shop.total} sellos y ganá premios.`}</p>
      </div>
      <Card>
        {!shop.writable ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Este comercio no está recibiendo nuevos clientes por el momento.</p> : (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">Ya tenés cuenta: sumá esta tarjeta con un toque. Tus otras tarjetas no se modifican.</p>
            {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
            <button className={btnCls} disabled={busy} onClick={join}>{busy ? 'Un momento…' : 'Sumar esta tarjeta'}</button>
          </div>
        )}
        {shop.terms && <p className="mt-4 text-xs text-slate-500">{shop.terms}</p>}
        <p className="mt-3 text-center text-sm"><Link href="/cuenta" className="underline">Ir a mis tarjetas</Link></p>
      </Card>
    </Shell>
  );
}
