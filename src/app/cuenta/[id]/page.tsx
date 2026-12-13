import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireCustomerPage } from '@/lib/customer-auth';
import { getPool, withContext } from '@/lib/db';
import { cardView } from '@/lib/customer-queries';
import CardScreen from '@/components/CardScreen';

export default async function TarjetaPage({ params }: { params: Promise<{ id: string }> }) {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const a = await requireCustomerPage();
  const v = await withContext(getPool(), a.ctx, (c) => cardView(c, id.data!));
  if (!v) notFound();
  return <CardScreen initial={v} />;
}
