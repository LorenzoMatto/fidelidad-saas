import type { Client } from './db';

export async function audit(c: Client, e: {
  shopId?: string | null; actorType: 'SUPER_ADMIN' | 'STAFF' | 'CUSTOMER' | 'SYSTEM'; actorId?: string | null;
  action: string; entity?: string; entityId?: string; before?: unknown; after?: unknown; ip?: string;
}) {
  await c.query(
    `INSERT INTO audit_logs (shop_id, actor_type, actor_id, action, entity, entity_id, before, after, ip)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [e.shopId ?? null, e.actorType, e.actorId ?? null, e.action, e.entity ?? null, e.entityId ?? null,
     e.before ? JSON.stringify(e.before) : null, e.after ? JSON.stringify(e.after) : null, e.ip ?? null],
  );
}
