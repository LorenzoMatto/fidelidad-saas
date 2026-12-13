import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import type { DbPool } from '@/lib/db';

export async function setupDb() {
  const db = new PGlite();
  await db.exec(readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync('migrations/' + f, 'utf8')).join('\n'));
  const pool: DbPool = {
    async connect() {
      return { query: async (t: string, p?: unknown[]) => { const r = await db.query(t, p as any[]); return { rows: r.rows as any[], rowCount: (r as any).affectedRows ?? r.rows.length }; }, release() {} };
    },
  };
  return { db, pool };
}

/** Datos de prueba creados como propietario (sin RLS): 2 comercios, dueños, cajero, clientes y tarjetas. */
export async function seedBasics(db: PGlite) {
  const q = async (sql: string, p: any[] = []) => (await db.query(sql, p)).rows as any[];
  const A = (await q(`INSERT INTO shops (slug,name,status,access_until) VALUES ('shop-a','Shop A','ACTIVE', now()+interval '30 days') RETURNING id`))[0].id;
  const B = (await q(`INSERT INTO shops (slug,name,status,access_until) VALUES ('shop-b','Shop B','ACTIVE', now()+interval '30 days') RETURNING id`))[0].id;
  const admin = (await q(`INSERT INTO users (email,name,password_hash,global_role) VALUES ('root@x.com','Root','h','SUPER_ADMIN') RETURNING id`))[0].id;
  const ownerA = (await q(`INSERT INTO users (email,name,password_hash) VALUES ('oa@x.com','OA','h') RETURNING id`))[0].id;
  const cashA = (await q(`INSERT INTO users (email,name,password_hash) VALUES ('ca@x.com','CA','h') RETURNING id`))[0].id;
  const ownerB = (await q(`INSERT INTO users (email,name,password_hash) VALUES ('ob@x.com','OB','h') RETURNING id`))[0].id;
  await q(`INSERT INTO shop_members (shop_id,user_id,role) VALUES ($1,$2,'OWNER'),($1,$3,'CASHIER'),($4,$5,'OWNER')`, [A, ownerA, cashA, B, ownerB]);
  const pA = (await q(`INSERT INTO programs (shop_id,name,display_name,total_stamps) VALUES ($1,'PA','A',6) RETURNING id`, [A]))[0].id;
  const pB = (await q(`INSERT INTO programs (shop_id,name,display_name,total_stamps) VALUES ($1,'PB','B',6) RETURNING id`, [B]))[0].id;
  const c1 = (await q(`INSERT INTO customers (name,phone,pin_hash) VALUES ('Juan','595981123456','h') RETURNING id`))[0].id;
  const c2 = (await q(`INSERT INTO customers (name,phone,pin_hash) VALUES ('Ana','595982000111','h') RETURNING id`))[0].id;
  const cardA1 = (await q(`INSERT INTO cards (shop_id,program_id,customer_id,public_code) VALUES ($1,$2,$3,'cA1') RETURNING id`, [A, pA, c1]))[0].id;
  const cardB1 = (await q(`INSERT INTO cards (shop_id,program_id,customer_id,public_code) VALUES ($1,$2,$3,'cB1') RETURNING id`, [B, pB, c1]))[0].id;
  await q(`INSERT INTO cards (shop_id,program_id,customer_id,public_code) VALUES ($1,$2,$3,'cB2')`, [B, pB, c2]);
  return { A, B, admin, ownerA, cashA, ownerB, pA, pB, c1, c2, cardA1, cardB1 };
}
