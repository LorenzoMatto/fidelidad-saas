import { Client } from 'pg';
// Habilita el login del rol de la app (app_user) con la contraseña indicada. Usalo después de migrar.
const url = process.env.DATABASE_ADMIN_URL; const pass = process.env.APP_DB_PASSWORD;
if (!url || !pass) { console.error('Faltan DATABASE_ADMIN_URL y APP_DB_PASSWORD'); process.exit(1); }
(async () => {
  const c = new Client({ connectionString: url }); await c.connect();
  await c.query(`ALTER ROLE app_user LOGIN PASSWORD '${pass.replace(/'/g, "''")}'`);
  await c.end(); console.log('Listo: app_user puede iniciar sesión. Usalo en DATABASE_URL.');
})().catch((e) => { console.error(e); process.exit(1); });
