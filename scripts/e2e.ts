/**
 * Prueba de punta a punta contra el servidor real (Next + Postgres).
 * Uso: con la app corriendo y la base recién sembrada (npm run setup:db), ejecutá: npm run e2e
 * Lee .env (DATABASE_ADMIN_URL, CRON_SECRET, SEED_ADMIN_*, SEED_DEMO_PASSWORD) y crea sus propios datos de prueba.
 * Importante: usala solo en bases de desarrollo; crea comercios y clientes de prueba.
 */
import assert from 'node:assert/strict';
import { Client as Pg } from 'pg';

const BASE = process.env.BASE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
const ALIAS: Record<string, string[]> = { ADMIN_EMAIL: ['SEED_ADMIN_EMAIL'], ADMIN_PASSWORD: ['SEED_ADMIN_PASSWORD'], SEED_PASSWORD: ['SEED_DEMO_PASSWORD'] };
const DEFAULTS: Record<string, string> = { SEED_OWNER_EMAIL: 'duenio@cafeoviedo.py' };
const env = (k: string) => { const v = [k, ...(ALIAS[k] ?? [])].map((x) => process.env[x]).find(Boolean) ?? DEFAULTS[k]; if (!v) throw new Error(`Falta la variable ${k} (ver PRUEBAS.md)`); return v; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

class Http {
  jar = new Map<string, string>();
  constructor(public ip: string) {}
  async req(path: string, o: { method?: string; json?: unknown; form?: FormData; origin?: string | null; noRedirect?: boolean; headers?: Record<string, string> } = {}) {
    const method = o.method ?? (o.json || o.form ? 'POST' : 'GET');
    const headers: Record<string, string> = { 'x-forwarded-for': this.ip, ...(o.headers ?? {}) };
    if (this.jar.size) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (method !== 'GET' && o.origin !== null) headers.origin = o.origin ?? BASE;
    if (o.json !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(BASE + path, { method, headers, body: o.json !== undefined ? JSON.stringify(o.json) : o.form, redirect: o.noRedirect ? 'manual' : 'follow' });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); const v = kv.slice(i + 1); if (v === '' || /expires=Thu, 01 Jan 1970/i.test(c)) this.jar.delete(kv.slice(0, i)); else this.jar.set(kv.slice(0, i), v); }
    const ct = r.headers.get('content-type') ?? '';
    const body = ct.includes('json') ? await r.json() : ct.startsWith('image/') ? Buffer.from(await r.arrayBuffer()) : await r.text();
    return { status: r.status, body: body as any, headers: r.headers };
  }
  page = async (path: string, mustContain?: string) => {
    const r = await this.req(path);
    assert.equal(r.status, 200, `${path} → ${r.status}`);
    assert.ok(!/Application error|Internal Server Error/i.test(r.body), `${path} muestra un error`);
    if (mustContain) assert.ok(r.body.includes(mustContain), `${path} debería contener «${mustContain}»`);
    return r.body as string;
  };
}

let ok = 0; const failed: string[] = [];
async function step(name: string, fn: () => Promise<void>) {
  try { await fn(); ok++; console.log(`  ✓ ${name}`); } catch (e: any) { failed.push(name); console.log(`  ✗ ${name}\n      ${String(e?.message ?? e).split('\n')[0]}`); }
}

(async () => {
  const admin = new Http('10.0.0.1'), owner = new Http('10.0.0.2'), cashier = new Http('10.0.0.3'), cust = new Http('10.0.0.4');
  const seedOwner = new Http('10.0.0.5'), seedCashier = new Http('10.0.0.6'), anon = new Http('10.0.0.7');
  const S: Record<string, any> = {};
  const db = new Pg({ connectionString: env('DATABASE_ADMIN_URL') }); await db.connect();
  const seedQr = (await db.query(`SELECT q.code FROM shop_qr q JOIN shops s ON s.id = q.shop_id WHERE s.slug = 'cafe-oviedo' AND q.active`)).rows[0].code as string;
  const login = async (c: Http, email: string, password: string) => { const r = await c.req('/api/auth/staff/login', { json: { email, password } }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

  console.log('\n[1] Super Admin');
  await step('inicia sesión', async () => { assert.equal((await login(admin, env('ADMIN_EMAIL'), env('ADMIN_PASSWORD'))).role, 'SUPER_ADMIN'); });
  for (const p of ['/admin', '/admin/comercios', '/admin/comercios/nuevo', '/admin/planes', '/admin/auditoria']) await step(`pantalla ${p}`, async () => { await admin.page(p); });
  await step('crea un plan', async () => { const r = await admin.req('/api/admin/plans', { json: { name: 'Plan E2E', pricePyg: 100000, maxCustomers: 50, maxCashiers: 3, maxPrograms: 1, graceDays: 7, active: true } }); assert.equal(r.status, 200); S.plan = r.body.id; });
  await step('crea un comercio con dueño, programa y QR', async () => {
    const r = await admin.req('/api/admin/shops', { json: { name: 'Panadería E2E', trialDays: 15, planId: S.plan, ownerName: 'Dueña E2E', ownerEmail: 'duena@e2e.test', ownerPassword: '', totalStamps: 6 } });
    assert.equal(r.status, 200, JSON.stringify(r.body)); Object.assign(S, { shop: r.body.shopId, qr: r.body.qrCode, ownerPass: r.body.ownerPassword }); assert.ok(S.ownerPass);
  });
  await step('rechaza comercio duplicado (409)', async () => { const r = await admin.req('/api/admin/shops', { json: { name: 'Panadería E2E', trialDays: 5, ownerName: 'Otra', ownerEmail: 'otra@e2e.test', ownerPassword: '', totalStamps: 6 } }); assert.equal(r.status, 409); });
  await step('detalle del comercio', async () => { await admin.page(`/admin/comercios/${S.shop}`, 'Panadería E2E'); });

  console.log('\n[2] Dueño del comercio');
  await step('inicia sesión con la contraseña generada', async () => { assert.equal((await login(owner, 'duena@e2e.test', S.ownerPass)).role, 'OWNER'); });
  for (const p of ['/panel', '/panel/caja', '/panel/clientes', '/panel/programa', '/panel/qr', '/panel/qr/imprimir?f=a4', '/panel/qr/imprimir?f=mostrador', '/panel/equipo']) await step(`pantalla ${p}`, async () => { await owner.page(p); });
  await step('sube un logo y lo asigna al programa', async () => {
    const fd = new FormData(); fd.append('file', new Blob([PNG], { type: 'image/png' }), 'logo.png');
    const up = await owner.req('/api/panel/assets', { form: fd }); assert.equal(up.status, 200, JSON.stringify(up.body)); S.logo = up.body.url;
    const pr = await owner.req('/api/panel/program', { json: { name: 'Club Panadería', displayName: 'Panadería E2E', primaryColor: '#7c2d12', secondaryColor: '#fde68a', description: 'Pan fresco', welcomeText: '¡Bienvenido!', terms: 'Un sello por compra.', totalStamps: 6, revealRewards: true, minMinutesBetweenStamps: 0, maxStampsPerDay: 20, logoUrl: S.logo, cardImageUrl: '' } });
    assert.equal(pr.status, 200, JSON.stringify(pr.body));
    const img = await anon.req(S.logo); assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png');
  });
  await step('rechaza archivos que no son imágenes', async () => { const fd = new FormData(); fd.append('file', new Blob(['<svg onload=alert(1)>'], { type: 'image/png' }), 'x.png'); assert.equal((await owner.req('/api/panel/assets', { form: fd })).status, 400); });
  await step('crea un premio de 3 sellos', async () => { const r = await owner.req('/api/panel/rewards', { json: { name: 'Café gratis', stampsRequired: 3, description: '', redeemConditions: 'Solo en el local', imageUrl: '', active: true } }); assert.equal(r.status, 200, JSON.stringify(r.body)); });
  await step('descarga el QR en PNG y SVG', async () => {
    const png = await owner.req('/api/panel/qr?format=png'); assert.equal(png.status, 200); assert.equal(png.body.subarray(1, 4).toString(), 'PNG');
    const svg = await owner.req('/api/panel/qr?format=svg'); assert.equal(svg.status, 200); assert.ok(String(svg.body).includes('<svg'));
  });
  await step('crea un cajero', async () => { const r = await owner.req('/api/panel/team', { json: { name: 'Caja E2E', email: 'caja@e2e.test', password: 'CajaE2E-Pass1' } }); assert.equal(r.status, 200, JSON.stringify(r.body)); });
  await step('la configuración queda guardada', async () => { await owner.page('/panel/programa', 'Panadería E2E'); await owner.page('/panel/equipo', 'Caja E2E'); });

  console.log('\n[3] Cliente');
  await step('abre el QR del local y ve el comercio', async () => { await anon.page(`/c/${S.qr}`, 'Panadería E2E'); });
  await step('QR inexistente → 404', async () => { assert.equal((await anon.req('/c/no-existe-123')).status, 404); });
  await step('se registra con el QR y recibe su tarjeta', async () => {
    const r = await cust.req('/api/auth/customer/register', { json: { name: 'Juan Pérez', phone: '0981 555 123', pin: '482916', shopCode: S.qr } });
    assert.equal(r.status, 200, JSON.stringify(r.body)); S.card = r.body.card.cardId; assert.equal(r.body.card.created, true);
  });
  await step('PIN débil rechazado', async () => { assert.equal((await new Http('10.0.0.8').req('/api/auth/customer/register', { json: { name: 'Pepe', phone: '0982 111 222', pin: '1234' } })).status, 400); });
  for (const p of ['/cuenta', '/cuenta/perfil']) await step(`pantalla ${p}`, async () => { await cust.page(p); });
  await step('ve su tarjeta con 0 sellos', async () => { await cust.page(`/cuenta/${S.card}`, 'Panadería E2E'); const v = await cust.req(`/api/me/cards/${S.card}`); assert.equal(v.body.stamps, 0); assert.equal(v.body.total, 6); });
  await step('escanear el QR del local otra vez no da sellos ni duplica la tarjeta', async () => {
    await cust.req(`/c/${S.qr}`); await cust.req('/api/me/join', { json: { shopCode: S.qr } });
    const list = await cust.req('/api/me/cards'); assert.equal(list.body.cards.length, 1); assert.equal(list.body.cards[0].stamps_current, 0);
  });

  console.log('\n[4] Caja: sellos y premios');
  await step('el cajero inicia sesión', async () => { assert.equal((await login(cashier, 'caja@e2e.test', 'CajaE2E-Pass1')).role, 'CASHIER'); });
  await step('pantalla de caja', async () => { await cashier.page('/panel/caja'); });
  const qrToken = async () => { const r = await cust.req(`/api/me/cards/${S.card}/qr`); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.token as string; };
  await step('identifica al cliente con su QR dinámico', async () => { S.t1 = await qrToken(); const r = await cashier.req('/api/panel/pos/identify', { json: { token: S.t1 } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.card.customerName, 'Juan Pérez'); });
  await step('suma 1 sello con el QR', async () => { const r = await cashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 1, idempotencyKey: 'e2e-key-0001', token: S.t1 } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.card.stamps, 1); assert.equal(r.body.duplicate, false); });
  await step('doble clic (misma clave) no suma dos veces', async () => { const r = await cashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 1, idempotencyKey: 'e2e-key-0001', token: S.t1 } }); assert.equal(r.status, 200); assert.equal(r.body.duplicate, true); assert.equal(r.body.card.stamps, 1); });
  await step('el mismo QR no sirve para otro sello (409)', async () => { const r = await cashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 1, idempotencyKey: 'e2e-key-0002', token: S.t1 } }); assert.equal(r.status, 409); assert.equal(r.body.error, 'QR_USADO'); });
  await step('QR manipulado rechazado', async () => { const r = await cashier.req('/api/panel/pos/identify', { json: { token: S.t1.slice(0, -3) + 'abc' } }); assert.equal(r.status, 400); });
  await step('ingreso manual por teléfono suma 2 sellos (marcado manual)', async () => {
    const id = await cashier.req('/api/panel/pos/identify', { json: { query: '0981555123' } }); assert.equal(id.body.method, 'MANUAL');
    const r = await cashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 2, idempotencyKey: 'e2e-key-0003' } }); assert.equal(r.status, 200); assert.equal(r.body.card.stamps, 3);
  });
  await step('el cliente ve sus sellos y el premio desbloqueado sin recargar nada', async () => {
    const v = await cust.req(`/api/me/cards/${S.card}`); assert.equal(v.body.stamps, 3);
    assert.equal(v.body.rewards.find((r: any) => r.name === 'Café gratis').state, 'available');
    assert.equal(v.body.movements.length, 2);
  });
  await step('canjea el premio con un QR nuevo y no se puede repetir', async () => {
    const t = await qrToken(); const r = await cashier.req('/api/panel/pos/redeem', { json: { cardId: S.card, rewardId: (await cashier.req('/api/panel/pos/identify', { json: { token: t } })).body.card.rewards.find((x: any) => x.stampsRequired === 3).id, token: t } });
    assert.equal(r.status, 200, JSON.stringify(r.body)); S.reward3 = r.body.card.rewards.find((x: any) => x.stampsRequired === 3).id; S.reward6 = r.body.card.rewards.find((x: any) => x.stampsRequired === 6).id;
    const again = await cashier.req('/api/panel/pos/redeem', { json: { cardId: S.card, rewardId: S.reward3, token: t } }); assert.ok([200, 409].includes(again.status)); // 200 duplicado inmediato o 409
    assert.equal((await cust.req(`/api/me/cards/${S.card}`)).body.redemptions.length, 1);
  });
  await step('no se puede canjear sin sellos suficientes', async () => { const r = await cashier.req('/api/panel/pos/redeem', { json: { cardId: S.card, rewardId: S.reward6 } }); assert.equal(r.status, 409); });
  await step('no se pasa del tamaño de la tarjeta', async () => { await cashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 2, idempotencyKey: 'e2e-key-0004' } }); await cashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 1, idempotencyKey: 'e2e-key-0005' } }); const r = await cashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 1, idempotencyKey: 'e2e-key-0006' } }); assert.equal(r.status, 409); assert.equal(r.body.error, 'TARJETA_COMPLETA'); });
  await step('canjear el premio final reinicia la tarjeta y se conserva el historial', async () => {
    const r = await cashier.req('/api/panel/pos/redeem', { json: { cardId: S.card, rewardId: S.reward6 } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.reset, true);
    const v = (await cust.req(`/api/me/cards/${S.card}`)).body; assert.equal(v.stamps, 0); assert.equal(v.redemptions.length, 2); assert.ok(v.movements.some((m: any) => m.reset));
  });
  await step('pantallas del dueño con datos reales', async () => { for (const p of ['/panel', '/panel/clientes', `/panel/clientes/${S.card}`]) await owner.page(p); await owner.page('/panel', 'Juan Pérez'); await cust.page(`/cuenta/${S.card}`); });

  console.log('\n[5] Un cliente, varios comercios');
  await step('suma la tarjeta de otro comercio con la misma cuenta', async () => {
    const r = await cust.req('/api/me/join', { json: { shopCode: seedQr } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.created, true);
    const l = (await cust.req('/api/me/cards')).body.cards; assert.equal(l.length, 2); assert.deepEqual(l.map((c: any) => c.stamps_current), [0, 0]);
    await cust.page('/cuenta');
  });

  console.log('\n[6] Aislamiento entre comercios y permisos');
  await step('el dueño del otro comercio inicia sesión', async () => { await login(seedOwner, env('SEED_OWNER_EMAIL'), env('SEED_PASSWORD')); await login(seedCashier, 'caja@cafeoviedo.py', env('SEED_PASSWORD')); });
  await step('no puede ver ni bloquear clientes ajenos', async () => {
    assert.equal((await seedOwner.req(`/panel/clientes/${S.card}`)).status, 404);
    assert.equal((await seedOwner.req(`/api/panel/customers/${S.card}`, { json: { op: 'block' } })).status, 404);
    const sum = await seedOwner.req('/api/panel/summary'); assert.equal(sum.status, 200); assert.equal(sum.body.stamps, 4); assert.equal(sum.body.customers, 2); // solo ve lo suyo: el cliente demo (4 sellos) y el que se sumó
  });
  await step('su cajero no puede sumar a tarjetas ajenas ni usar QR de otro comercio', async () => {
    const a = await seedCashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 1, idempotencyKey: 'cross-0001' } }); assert.equal(a.status, 404);
    const t = await qrToken(); const b = await seedCashier.req('/api/panel/pos/identify', { json: { token: t } }); assert.equal(b.status, 403); assert.equal(b.body.error, 'QR_OTRO_COMERCIO');
    assert.equal((await seedCashier.req('/api/panel/pos/identify', { json: { query: '0981555123' } })).status, 200); // este cliente también tiene tarjeta en su comercio (0 sellos), pero no ve la ajena
  });
  await step('el cajero no puede editar programa, QR ni equipo', async () => {
    assert.equal((await cashier.req('/api/panel/program', { json: { name: 'X', displayName: 'X', primaryColor: '#000000', secondaryColor: '#ffffff', totalStamps: 6, revealRewards: true } })).status, 403);
    assert.equal((await cashier.req('/api/panel/qr/regenerate', { json: {} })).status, 403);
    assert.equal((await cashier.req('/api/panel/team', { json: { name: 'Hack', email: 'h@h.com' } })).status, 403);
    assert.equal((await cashier.req('/panel/programa', { noRedirect: true })).status, 307);
  });
  await step('cada rol solo entra a lo suyo', async () => {
    assert.equal((await owner.req('/api/admin/plans', { json: { name: 'x', pricePyg: 1, graceDays: 1, active: true } })).status, 403);
    assert.equal((await owner.req('/admin', { noRedirect: true })).status, 307);
    assert.equal((await cust.req('/api/panel/summary')).status, 401);
    assert.equal((await cust.req('/api/admin/sweep', { json: {} })).status, 401);
    assert.equal((await owner.req('/api/me/cards')).status, 401);
    assert.equal((await anon.req('/panel', { noRedirect: true })).status, 307); assert.equal((await anon.req('/cuenta', { noRedirect: true })).status, 307);
  });
  await step('rechaza solicitudes de otro origen (CSRF)', async () => { assert.equal((await owner.req('/api/panel/program', { json: {}, origin: 'https://evil.example' })).status, 403); assert.equal((await owner.req('/api/panel/program', { json: {}, origin: null })).status, 403); });

  console.log('\n[7] Suscripciones');
  await step('suspender bloquea sellos, conserva datos y el cliente lo ve', async () => {
    assert.equal((await admin.req(`/api/admin/shops/${S.shop}`, { json: { op: 'status', status: 'SUSPENDED', reason: 'Prueba' } })).status, 200);
    const r = await cashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 1, idempotencyKey: 'susp-0001' } }); assert.equal(r.status, 403); assert.equal(r.body.error, 'COMERCIO_INACTIVO');
    assert.equal((await cust.req(`/api/me/cards/${S.card}/qr`)).status, 403);
    const v = await cust.req(`/api/me/cards/${S.card}`); assert.equal(v.body.shop.writable, false); assert.equal(v.body.redemptions.length, 2);
    await owner.page('/panel', 'suspendido'); await owner.page('/panel/clientes', 'Juan Pérez');
    assert.equal((await owner.req('/api/panel/rewards', { json: { name: 'Nuevo', stampsRequired: 2, description: '', redeemConditions: '', imageUrl: '', active: true } })).status, 403);
  });
  await step('reactivar devuelve el servicio', async () => { assert.equal((await admin.req(`/api/admin/shops/${S.shop}`, { json: { op: 'reactivate', as: 'TRIAL' } })).status, 200); const r = await cashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 1, idempotencyKey: 'react-0001' } }); assert.equal(r.status, 200, JSON.stringify(r.body)); });
  await step('el vencimiento automático pasa a pendiente de pago y avisa', async () => {
    await db.query(`UPDATE shops SET access_until = now() - interval '1 hour' WHERE id = $1`, [S.shop]);
    const s = await admin.req('/api/admin/sweep', { json: {} }); assert.equal(s.status, 200); assert.ok(s.body.expired >= 1);
    assert.equal((await cashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 1, idempotencyKey: 'exp-0001' } })).status, 403);
    await owner.page('/panel', 'Tu acceso venció');
    const d = await admin.page(`/admin/comercios/${S.shop}`); assert.ok(d.includes('Pendiente de pago'));
  });
  await step('registrar el pago lo reactiva y vuelve a funcionar', async () => {
    assert.equal((await admin.req(`/api/admin/shops/${S.shop}`, { json: { op: 'payment', amountPyg: 100000, method: 'Transferencia', months: 1, planId: S.plan, reactivate: true } })).status, 200);
    assert.equal((await cashier.req('/api/panel/pos/stamp', { json: { cardId: S.card, delta: 1, idempotencyKey: 'paid-0001' } })).status, 200);
    await admin.page(`/admin/comercios/${S.shop}`, 'Transferencia');
  });
  await step('el cron exige el secreto', async () => {
    assert.equal((await anon.req('/api/cron/subscriptions')).status, 401);
    assert.equal((await anon.req('/api/cron/subscriptions', { headers: { authorization: 'Bearer incorrecto-incorrecto' } })).status, 401);
    const r = await anon.req('/api/cron/subscriptions', { headers: { authorization: `Bearer ${env('CRON_SECRET')}` } }); assert.equal(r.status, 200); assert.equal(r.body.ok, true);
  });
  await step('el límite del plan se aplica (cajeros)', async () => {
    assert.equal((await owner.req('/api/panel/team', { json: { name: 'Caja 2', email: 'caja2@e2e.test' } })).status, 200);
    assert.equal((await owner.req('/api/panel/team', { json: { name: 'Caja 3', email: 'caja3@e2e.test' } })).status, 200);
    const r = await owner.req('/api/panel/team', { json: { name: 'Caja 4', email: 'caja4@e2e.test' } }); assert.equal(r.status, 403); assert.equal(r.body.error, 'LIMITE_PLAN');
  });
  await db.end();

  console.log('\n[8] Cuenta y sesiones');
  await step('el cliente cambia su PIN y puede ingresar con el nuevo', async () => {
    assert.equal((await cust.req('/api/me/pin', { json: { currentPin: '000999', newPin: '951753' } })).status, 401);
    assert.equal((await cust.req('/api/me/pin', { json: { currentPin: '482916', newPin: '951753' } })).status, 200);
    const c2 = new Http('10.0.0.9'); assert.equal((await c2.req('/api/auth/customer/login', { json: { phone: '0981555123', pin: '482916' } })).status, 401);
    assert.equal((await c2.req('/api/auth/customer/login', { json: { phone: '0981555123', pin: '951753' } })).status, 200);
  });
  await step('demasiados intentos fallidos → 429', async () => {
    const t = new Http('10.0.0.10'); let last = 0;
    for (let i = 0; i < 7; i++) last = (await t.req('/api/auth/staff/login', { json: { email: 'duena@e2e.test', password: 'incorrecta' } })).status;
    assert.equal(last, 429);
    assert.equal((await new Http('10.0.0.11').req('/api/auth/staff/login', { json: { email: 'duena@e2e.test', password: S.ownerPass } })).status, 429); // la cuenta queda bloqueada un rato
  });
  await step('cerrar sesión la revoca en el servidor (la cookie vieja ya no sirve)', async () => {
    const stale = new Map(cashier.jar);
    assert.equal((await cashier.req('/api/auth/logout', { json: { kind: 'staff' } })).status, 200);
    const old = new Http('10.0.0.3'); old.jar = stale; assert.equal((await old.req('/api/panel/pos/recent')).status, 401);
  });
  await step('el registro de auditoría muestra las acciones', async () => {
    assert.ok((await admin.page('/admin/auditoria?action=STAMP_ADDED')).includes('Sello entregado'));
    assert.ok((await admin.page('/admin/auditoria?action=REWARD_REDEEMED')).includes('Premio canjeado'));
    assert.ok((await admin.page(`/admin/auditoria?shop=${S.shop}&action=SHOP_STATUS_CHANGED`)).includes('Cambio de estado'));
  });

  console.log(`\nResultado: ${ok} pasaron, ${failed.length} fallaron`);
  if (failed.length) { console.log('Fallaron:\n - ' + failed.join('\n - ')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
