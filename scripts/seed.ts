import { Client } from 'pg';
import { randomBytes } from 'node:crypto';
import { hash } from '@node-rs/argon2';

const url = process.env.DATABASE_ADMIN_URL;
if (!url) { console.error('Falta DATABASE_ADMIN_URL'); process.exit(1); }
const H = (s: string) => hash(s, { memoryCost: 19456, timeCost: 2, parallelism: 1 });

(async () => {
  const c = new Client({ connectionString: url });
  await c.connect();
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@fidelidad.local';
  const adminPass = process.env.SEED_ADMIN_PASSWORD ?? randomBytes(9).toString('base64url');
  const demoPass = process.env.SEED_DEMO_PASSWORD ?? randomBytes(9).toString('base64url');
  await c.query('BEGIN');
  const plan = (await c.query(`INSERT INTO plans (name, price_pyg, max_customers, max_cashiers, max_programs) VALUES ('Básico', 0, 500, 2, 1) RETURNING id`)).rows[0].id;
  const admin = await c.query(`INSERT INTO users (email, name, password_hash, global_role) VALUES ($1,'Super Admin',$2,'SUPER_ADMIN') ON CONFLICT DO NOTHING RETURNING id`, [adminEmail, await H(adminPass)]);
  const shop = (await c.query(`INSERT INTO shops (slug, name, status, access_until, plan_id) VALUES ('cafe-oviedo','Café Oviedo','TRIAL', now() + interval '15 days', $1) RETURNING id`, [plan])).rows[0].id;
  const owner = (await c.query(`INSERT INTO users (email, name, password_hash) VALUES ('duenio@cafeoviedo.py','Dueño Café Oviedo',$1) RETURNING id`, [await H(demoPass)])).rows[0].id;
  const cashier = (await c.query(`INSERT INTO users (email, name, password_hash) VALUES ('caja@cafeoviedo.py','Caja Café Oviedo',$1) RETURNING id`, [await H(demoPass)])).rows[0].id;
  await c.query(`INSERT INTO shop_members (shop_id, user_id, role) VALUES ($1,$2,'OWNER'), ($1,$3,'CASHIER')`, [shop, owner, cashier]);
  const prog = (await c.query(`INSERT INTO programs (shop_id, name, display_name, total_stamps, primary_color, welcome_text, terms)
    VALUES ($1,'Club Café Oviedo','Café Oviedo',10,'#b45309','Juntá 10 sellos y ganá premios en Café Oviedo.','Un sello por consumo. Premios no acumulables con otras promociones.') RETURNING id`, [shop])).rows[0].id;
  await c.query(`INSERT INTO rewards (shop_id, program_id, name, stamps_required) VALUES ($1,$2,'Café gratis',3), ($1,$2,'20% de descuento',6), ($1,$2,'Producto gratis',10)`, [shop, prog]);
  const qr = randomBytes(9).toString('base64url');
  await c.query(`INSERT INTO shop_qr (shop_id, code) VALUES ($1,$2)`, [shop, qr]);
  // Datos de demostración: un cliente con 4 sellos y espera mínima en 0 para probar rápido
  await c.query('UPDATE programs SET min_minutes_between_stamps = 0 WHERE id = $1', [prog]);
  const cust = (await c.query(`INSERT INTO customers (name, phone, pin_hash) VALUES ('Juan Pérez','595981123456',$1) RETURNING id`, [await H('482916')])).rows[0].id;
  const card = (await c.query(`INSERT INTO cards (shop_id, program_id, customer_id, public_code) VALUES ($1,$2,$3,'juan-oviedo-01') RETURNING id`, [shop, prog, cust])).rows[0].id;
  for (let i = 1; i <= 4; i++) await c.query(`INSERT INTO stamp_ledger (shop_id, card_id, customer_id, staff_id, delta, idempotency_key, method) VALUES ($1,$2,$3,$4,1,$5,'MANUAL')`, [shop, card, cust, cashier, `seed-${i}`]);
  await c.query('COMMIT');
  await c.end();
  console.log('\n=== SEED LISTO (guardá estas credenciales, no se vuelven a mostrar) ===');
  console.log(`Super Admin : ${adminEmail} / ${adminPass}`);
  console.log(`Dueño       : duenio@cafeoviedo.py / ${demoPass}`);
  console.log(`Cajero      : caja@cafeoviedo.py   / ${demoPass}`);
  console.log(`Cliente demo: 0981 123 456 / PIN 482916 (Juan Pérez, 4 de 10 sellos)`);
  console.log(`QR del local: /c/${qr}\n`);
})().catch((e) => { console.error(e); process.exit(1); });
