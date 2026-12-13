import { redirect } from 'next/navigation';
import { getAuth } from './guards';
import type { Auth } from './auth-service';

export async function requireCustomerPage(): Promise<Auth & { kind: 'CUSTOMER'; customerId: string }> {
  const a = await getAuth('customer');
  if (!a || a.kind !== 'CUSTOMER') redirect('/ingresar');
  return a as Auth & { kind: 'CUSTOMER'; customerId: string };
}
