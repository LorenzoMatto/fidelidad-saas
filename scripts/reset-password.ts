import { Client } from 'pg';
import { hash } from '@node-rs/argon2';

const [email, pass] = process.argv.slice(2);

if (!process.env.DATABASE_ADMIN_URL || !email || !pass || pass.length < 8) {
  console.error('Uso: reset-password.ts <email> <clave de 8+ caracteres>'); process.exit(1);
}

(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_ADMIN_URL }); await c.connect();
  const h = await hash(pass, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const r = await c.query('UPDATE users SET password_hash = $1 WHERE lower(email) = lower($2) RETURNING id', [h, email]);
  if (!r.rowCount) { console.error('No existe ese usuario'); process.exit(1); }
  await c.query("UPDATE sessions SET revoked_at = now() WHERE subject_type = 'USER' AND subject_id = $1 AND revoked_at IS NULL", [r.rows[0].id]);
  await c.query('DELETE FROM auth_attempts WHERE bucket = $1', ['staff:' + email.toLowerCase()]);
  await c.end(); console.log('Contraseña actualizada y bloqueo por intentos limpiado.');
})().catch((e) => { console.error(e); process.exit(1); });
