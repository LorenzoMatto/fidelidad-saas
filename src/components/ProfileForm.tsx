'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from './api-client';
import { btnCls, inputCls, Card } from './ui';

type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? 'status' : 'alert'} className={`text-sm ${m.ok ? 'text-emerald-700' : 'text-red-600'}`}>{m.text}</p> : null);

export default function ProfileForm({ name: initial, phone }: { name: string; phone: string }) {
  const router = useRouter();
  const [name, setName] = useState(initial); const [nm, setNm] = useState<Msg>(null);
  const [pin, setPin] = useState({ currentPin: '', newPin: '' }); const [pm, setPm] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  async function saveName(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setNm(null);
    try { await post('/api/me/profile', { name }); setNm({ ok: true, text: 'Nombre actualizado.' }); router.refresh(); } catch (e: any) { setNm({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  async function savePin(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setPm(null);
    try { await post('/api/me/pin', pin); setPin({ currentPin: '', newPin: '' }); setPm({ ok: true, text: 'PIN actualizado. Se cerró tu sesión en otros dispositivos.' }); } catch (e: any) { setPm({ ok: false, text: e.message }); } finally { setBusy(false); }
  }
  async function logout() { await post('/api/auth/logout', { kind: 'customer' }); router.replace('/ingresar'); router.refresh(); }

  return (
    <div className="space-y-4">
      <Card>
        <form onSubmit={saveName} className="space-y-3">
          <h2 className="font-semibold">Mis datos</h2>
          <label className="block text-sm"><span className="mb-1 block text-slate-600">Celular (no se puede cambiar)</span><input className={`${inputCls} bg-slate-50 text-slate-500`} value={phone} disabled /></label>
          <label className="block text-sm"><span className="mb-1 block text-slate-600">Nombre</span><input className={inputCls} required minLength={2} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <Note m={nm} /><button className={btnCls} disabled={busy || name.trim().length < 2}>Guardar nombre</button>
        </form>
      </Card>
      <Card>
        <form onSubmit={savePin} className="space-y-3">
          <h2 className="font-semibold">Cambiar PIN</h2>
          <input className={inputCls} type="password" inputMode="numeric" pattern="\d{4,6}" placeholder="PIN actual" autoComplete="current-password" required value={pin.currentPin} onChange={(e) => setPin({ ...pin, currentPin: e.target.value })} />
          <input className={inputCls} type="password" inputMode="numeric" pattern="\d{4,6}" placeholder="PIN nuevo (4 a 6 números)" autoComplete="new-password" required value={pin.newPin} onChange={(e) => setPin({ ...pin, newPin: e.target.value })} />
          <Note m={pm} /><button className={btnCls} disabled={busy}>Cambiar PIN</button>
        </form>
      </Card>
      <button onClick={logout} className="w-full rounded-xl bg-white px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-200">Cerrar sesión</button>
    </div>
  );
}
