'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from './api-client';
import { btnCls } from './ui';

export default function ShopPicker({ shops }: { shops: { id: string; name: string }[] }) {
  const router = useRouter();
  const [err, setErr] = useState('');
  return (
    <div className="flex flex-col gap-3">
      {shops.map((s) => (
        <button key={s.id} className={btnCls} onClick={async () => {
          try { await post('/api/auth/staff/select-shop', { shopId: s.id }); router.refresh(); } catch (e: any) { setErr(e.message); }
        }}>{s.name}</button>
      ))}
      {err && <p className="text-sm text-red-600">{err}</p>}
    </div>
  );
}
