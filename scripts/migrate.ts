import { Client } from 'pg';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const url = process.env.DATABASE_ADMIN_URL;
if (!url) { console.error('Falta DATABASE_ADMIN_URL (conexión del propietario)'); process.exit(1); }

(async () => {
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await c.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  for (const f of readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    console.log('Aplicando', f);
    await c.query('BEGIN');
    try { await c.query(readFileSync(join('migrations', f), 'utf8')); await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]); await c.query('COMMIT'); }
    catch (e) { await c.query('ROLLBACK'); throw e; }
  }
  await c.end();
  console.log('Migraciones al día.');
})().catch((e) => { console.error(e); process.exit(1); });
