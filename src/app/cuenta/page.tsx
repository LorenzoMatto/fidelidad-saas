import Link from 'next/link';
import { requireCustomerPage } from '@/lib/customer-auth';
import { getPool, withContext } from '@/lib/db';
import { myCards, myProfile } from '@/lib/customer-queries';
import CardView from '@/components/CardView';

export default async function Cuenta() {
  const a = await requireCustomerPage();
  const [cards, me] = await withContext(getPool(), a.ctx, async (c) => [await myCards(c), await myProfile(c)] as const);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Hola{me ? `, ${me.name.split(' ')[0]}` : ''} 👋</h1>
      {cards.length === 0 && (
        <div className="rounded-2xl bg-white p-5 text-center shadow-sm ring-1 ring-slate-200">
          <p className="font-semibold">Todavía no tenés tarjetas</p>
          <p className="mt-1 text-sm text-slate-600">Escaneá el QR de un comercio con la cámara de tu celular para sumar la primera.</p>
        </div>
      )}
      {cards.map((c) => (
        <Link key={c.id} href={`/cuenta/${c.id}`} className="block space-y-2 rounded-3xl transition active:scale-[.99]" aria-label={`Abrir tarjeta de ${c.shop_name}`}>
          <CardView title={c.display_name} subtitle={c.program_name} primary={c.primary_color} secondary={c.secondary_color} total={c.total_stamps} stamps={Math.min(c.stamps_current, c.total_stamps)} logoUrl={c.logo_url} imageUrl={c.card_image_url} />
          <div className="flex flex-wrap items-center gap-2 px-1 text-sm">
            {c.status === 'BLOCKED' ? <span className="rounded-full bg-red-100 px-3 py-1 font-semibold text-red-700">Tarjeta bloqueada</span>
              : c.available_rewards > 0 ? <span className="reward-glow rounded-full bg-emerald-100 px-3 py-1 font-semibold text-emerald-800">🎁 {c.available_rewards} premio{c.available_rewards === 1 ? '' : 's'} para canjear</span>
              : c.next_goal ? <span className="text-slate-600">Te faltan <b>{Math.max(0, c.next_goal - c.stamps_current)}</b> sello{c.next_goal - c.stamps_current === 1 ? '' : 's'} para tu próximo premio</span>
              : <span className="text-slate-600">¡Completaste todos los objetivos!</span>}
            {!c.shop_writable && <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">Comercio sin entrega de sellos por ahora</span>}
          </div>
        </Link>
      ))}
      {cards.length > 0 && <p className="text-center text-xs text-slate-500">Para sumar otro comercio, escaneá su QR con tu cámara.</p>}
    </div>
  );
}
