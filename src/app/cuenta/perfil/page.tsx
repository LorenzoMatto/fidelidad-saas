import { requireCustomerPage } from '@/lib/customer-auth';
import { getPool, withContext } from '@/lib/db';
import { myProfile } from '@/lib/customer-queries';
import ProfileForm from '@/components/ProfileForm';

export default async function Perfil() {
  const a = await requireCustomerPage();
  const me = await withContext(getPool(), a.ctx, myProfile);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Mi perfil</h1>
      <ProfileForm name={me?.name ?? ''} phone={(me?.phone ?? '').replace(/^595/, '0')} />
    </div>
  );
}
