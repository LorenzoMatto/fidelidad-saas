import { requirePanel } from '@/lib/panel-auth';
import { getPool, withContext } from '@/lib/db';
import { recentActivity } from '@/lib/stamp-service';
import PosScreen from '@/components/pos/PosScreen';

export default async function Caja() {
  const a = await requirePanel(['OWNER', 'CASHIER']);
  const recent = await withContext(getPool(), a.ctx, (c) => recentActivity(c, 5));
  return <PosScreen initialRecent={JSON.parse(JSON.stringify(recent))} />;
}
