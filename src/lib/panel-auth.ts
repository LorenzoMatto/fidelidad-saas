import { redirect } from 'next/navigation';
import { getAuth } from './guards';
import type { Auth } from './auth-service';

export type PanelAuth = Auth & { kind: 'OWNER' | 'CASHIER'; shopId: string; userId: string };
export async function requirePanel(roles: ('OWNER' | 'CASHIER')[] = ['OWNER', 'CASHIER']): Promise<PanelAuth> {
  const a = await getAuth('staff');
  if (!a || a.kind === 'CUSTOMER') redirect('/staff/login');
  if (a.kind === 'SUPER_ADMIN') redirect('/admin');
  if (a.kind === 'NO_SHOP') redirect('/panel');
  if (!roles.includes(a.kind)) redirect('/panel');
  return a as PanelAuth;
}
