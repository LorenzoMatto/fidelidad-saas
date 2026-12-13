import { requirePanel } from '@/lib/panel-auth';
import { getPool, withContext } from '@/lib/db';
import { programWithRewards } from '@/lib/shop-queries';
import ProgramEditor from '@/components/panel/ProgramEditor';

export default async function Programa() {
  const a = await requirePanel(['OWNER']);
  const d = await withContext(getPool(), a.ctx, programWithRewards);
  if (!d) return <p className="text-slate-600">Tu comercio todavía no tiene un programa activo. Contactá al administrador.</p>;
  const p = d.program;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Programa de fidelización</h1>
      <ProgramEditor
        program={{ name: p.name, displayName: p.display_name, primaryColor: p.primary_color, secondaryColor: p.secondary_color, description: p.description ?? '', welcomeText: p.welcome_text ?? '', terms: p.terms ?? '', totalStamps: p.total_stamps, revealRewards: p.reveal_rewards, minMinutesBetweenStamps: p.min_minutes_between_stamps, maxStampsPerDay: p.max_stamps_per_day, logoUrl: p.logo_url ?? '', cardImageUrl: p.card_image_url ?? '' }}
        rewards={d.rewards.map((r: any) => ({ id: r.id, name: r.name, description: r.description ?? '', redeemConditions: r.redeem_conditions ?? '', stampsRequired: r.stamps_required, imageUrl: r.image_url ?? '', active: r.active }))} />
    </div>
  );
}
