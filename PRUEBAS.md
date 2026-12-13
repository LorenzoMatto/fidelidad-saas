# Guía para probar el sistema completo

## 0. Requisitos
- Node.js 20.6 o superior.
- Una base PostgreSQL: Docker (`docker compose up -d`) **o** una base gratuita en Neon/Supabase.

## 1. Instalación (10 minutos)
```bash
npm install
cp .env.example .env
```
Editá `.env`:
- Con Docker, los valores de ejemplo ya funcionan. Solo cambiá `SESSION_SECRET`, `CRON_SECRET` y la clave de `app_user` (en `DATABASE_URL` **y** `APP_DB_PASSWORD`, la misma).
- Con Neon/Supabase (agregá `?sslmode=require` al final de las URLs): poné la URL del propietario en `DATABASE_ADMIN_URL`, y en `DATABASE_URL` la misma URL pero con usuario `app_user` y la clave que elijas en `APP_DB_PASSWORD`.
- Fijá `SEED_DEMO_PASSWORD` (contraseña del dueño y cajero demo) y `SEED_ADMIN_PASSWORD` (la tuya de Super Admin).

```bash
npm run setup:db      # migra, habilita app_user y siembra datos demo
npm run dev           # abre http://localhost:3000
```
El seed imprime los accesos. Si no definiste contraseñas, **se muestran una sola vez**.

## 2. Accesos de demostración
| Rol | Ingreso | Usuario | Contraseña |
|---|---|---|---|
| Super Admin | `/staff/login` | `SEED_ADMIN_EMAIL` | `SEED_ADMIN_PASSWORD` |
| Dueño (Café Oviedo) | `/staff/login` | `duenio@cafeoviedo.py` | `SEED_DEMO_PASSWORD` |
| Cajero (Café Oviedo) | `/staff/login` | `caja@cafeoviedo.py` | `SEED_DEMO_PASSWORD` |
| Cliente demo (4 de 10 sellos) | `/ingresar` | `0981 123 456` | PIN `482916` |

El enlace del QR del local lo imprime el seed (`/c/<código>`) y también está en el panel del dueño → **Código QR**.

## 3. Prueba automática (opcional, 1 minuto)
Con la app corriendo (`npm run build && npm start`) y la base recién sembrada: `npm run e2e`. Crea sus propios comercios de prueba, así que usala solo en una base de desarrollo.

## 4. Recorrido manual sugerido

### A. Super Admin
1. Entrá a `/staff/login` como Super Admin → **Resumen** (cifras, gráfico, estados).
2. **Planes**: creá «Básico» con límite de 2 cajeros y 100 clientes, 7 días de gracia.
3. **Comercios → Nuevo**: creá «Panadería Prueba» con 15 días de prueba y ese plan. Copiá la contraseña generada (se muestra una vez).
4. Abrí el comercio: probá **Extender acceso**, **Registrar pago**, **Suspender** y **Reactivar**. Mirá el estado cambiar.
5. **Auditoría**: verificá que quedó cada acción con quién y cuándo.

### B. Dueño del comercio
1. Entrá como dueño (`duenio@cafeoviedo.py`).
2. **Programa**: cambiá colores, subí un logo (PNG/JPG hasta 500 KB), probá ocultar los premios, agregá un premio de 3 sellos. Mirá la vista previa de la tarjeta.
3. **Código QR**: descargá el PNG, abrí **Imprimir cartel** y **Imprimir para mostrador**.
4. **Equipo**: creá un cajero. Intentá crear uno más del límite del plan → debe avisar.
5. **Clientes**: buscá a Juan Pérez, abrí su ficha, bloquealo y desbloquealo.

### C. Cliente
1. Abrí el enlace del QR del local (`/c/<código>`) en el celular (o en otra ventana privada).
2. Registrate con nombre, celular y PIN → ves tu tarjeta con 0 sellos.
3. Volvé a abrir el mismo enlace: **no** suma sellos ni duplica tarjeta.
4. Abrí el QR de otro comercio con la misma sesión → se suma una segunda tarjeta, independiente.
5. En tu tarjeta tocá **Mostrar mi QR para sumar sellos**.

### D. Caja (cajero o dueño)
1. Entrá como cajero → **Caja**.
2. **Escanear QR del cliente** (la cámara requiere HTTPS; en `localhost` de la misma computadora funciona con la webcam). Sin cámara: usá el ingreso manual con el teléfono.
3. Sumá +1 sello → en la pantalla del cliente aparece solo, con animación.
4. Probá doble clic en «+1» → suma una sola vez. Reusá el mismo QR para otro sello → pide QR nuevo.
5. Llegá a 3 sellos → el premio aparece **Desbloqueado** en el cliente → en Caja tocá **Canjear** y **Confirmar canje**.
6. Completá la tarjeta y canjeá el premio final → la tarjeta se **reinicia** (el historial se conserva).

### E. Vencimientos
1. Para simular un vencimiento sin esperar (en una base de desarrollo):
   ```sql
   UPDATE shops SET access_until = now() - interval '1 hour' WHERE slug = 'cafe-oviedo';
   ```
2. Como Super Admin tocá **Revisar vencimientos ahora** → pasa a *Pendiente de pago*.
3. El cajero ya no puede sumar sellos, pero el dueño y los clientes ven todo su historial. El dueño ve un aviso.
4. Como Super Admin, **Registrar pago** → vuelve a *Activo* y todo funciona.

## 5. Si algo falla
- **«permission denied» / datos de otros comercios visibles:** estás conectando la app con el propietario. `DATABASE_URL` debe usar `app_user`.
- **La cámara no abre:** necesita HTTPS (o `localhost`). Usá la versión desplegada o el ingreso manual.
- **«Falta SESSION_SECRET»:** definí un valor de 32+ caracteres en `.env`.
- **El cron no corre en local:** usá el botón «Revisar vencimientos ahora» o `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/subscriptions`.
- Comandos útiles: `npm test` (pruebas automáticas) y `npm run typecheck`.
