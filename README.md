# Fidelidad — plataforma SaaS de tarjetas de fidelización digitales

Sistema web (sin instalar nada) para que comercios de cualquier rubro creen su programa de sellos y premios, y sus clientes acumulen sellos escaneando un QR. Multi-comercio, multi-usuario y preparado para venderse por suscripción.

**Tres niveles:** Super Admin (vos) · Panel del comercio (dueño y cajeros) · Cliente final (tarjeta web, sin panel).

Stack: Next.js 15 (App Router) · TypeScript · Tailwind · PostgreSQL (con seguridad por filas, RLS) · `pg` · `jose` · `zod` · `@node-rs/argon2` · `qrcode` / `qrcode.react` · `html5-qrcode`.

## Qué incluye

| Área | Funciones |
|---|---|
| **Super Admin** (`/admin`) | Resumen con estadísticas, alta y edición de comercios, estados (prueba, activo, pendiente de pago, suspendido, vencido), días de prueba, extensiones gratis, pagos manuales, planes y límites, uso del plan, auditoría completa, botón «Revisar vencimientos ahora». |
| **Comercio** (`/panel`) | Resumen, **Caja** (escáner QR + ingreso manual, sellos, canjes), clientes (búsqueda, historial, bloqueo), programa (identidad visual, premios múltiples, reglas), código QR (descarga, impresión A4 y mostrador, regenerar), equipo de cajeros. |
| **Cliente** (`/cuenta`) | Registro/ingreso con celular y PIN, una cuenta con tarjetas de varios comercios, tarjeta con sellos animados, premios con presentación especial, QR dinámico, historial, condiciones, perfil. |
| **Suscripciones** | Vencimiento automático diario, período de gracia por plan, avisos de vencimiento, suspensión que **no borra nada**, reactivación por pago o extensión. |

## Seguridad (resumen)
- **Aislamiento por comercio en la base de datos (RLS):** un comercio no puede leer ni escribir datos de otro, incluso ante un error de código. La app se conecta con un rol sin privilegios (`app_user`).
- **Sellos a prueba de manipulación:** el saldo solo cambia por un historial inmutable (no se puede editar ni borrar, ni siquiera por el Super Admin). Cada movimiento guarda cajero, hora e identificador único.
- **QR dinámico firmado** (3 minutos, un uso para sumar y uno para canjear) + clave de idempotencia (doble clic no duplica) + bloqueo por tarjeta + espera mínima y máximo diario configurables.
- **Reglas en la base:** tope de sellos, canje solo con sellos suficientes, ciclo nuevo al canjear el premio final, límites del plan, comercio suspendido sin escritura.
- Contraseñas con argon2id, sesiones revocables en el servidor, límite de intentos, CSRF por origen, cabeceras de seguridad, validación con Zod en cada endpoint, auditoría con antes/después.
- El QR del local **solo identifica al comercio**: escanearlo repetidamente nunca entrega sellos.

## Puesta en marcha
Ver **[PRUEBAS.md](PRUEBAS.md)** (instalación paso a paso y guía de pruebas manuales). Resumen:

```bash
docker compose up -d            # o usá una base en Neon / Supabase
cp .env.example .env            # completá los valores
npm install
npm run setup:db                # migra, habilita app_user y siembra datos demo
npm run dev                     # http://localhost:3000
```

## Scripts
| Comando | Qué hace |
|---|---|
| `npm run dev` / `build` / `start` | Desarrollo y producción |
| `npm run setup:db` | `db:migrate` + `db:app-role` + `db:seed` |
| `npm test` | 111 pruebas automáticas (aislamiento, seguridad, sellos, canjes, suscripciones…) sobre Postgres real en memoria |
| `npm run e2e` | 64 verificaciones de punta a punta contra la app corriendo y tu base **de desarrollo** |
| `npm run typecheck` | Verificación de tipos |

## Despliegue (Vercel + Neon o Supabase)
1. Creá la base Postgres. Anotá la URL del **propietario** (`DATABASE_ADMIN_URL`).
2. Desde tu computadora: `npm run db:migrate`, `npm run db:app-role` y `npm run db:seed` apuntando a esa base.
3. En Vercel definí las variables: `DATABASE_URL` (rol `app_user`, **no** el propietario), `SESSION_SECRET`, `CRON_SECRET`, `NEXT_PUBLIC_APP_URL` (tu dominio https). Opcional: `QR_SECRET`.
4. `vercel.json` ya programa el cron diario `/api/cron/subscriptions` (vencimientos, gracia, avisos). Vercel envía `CRON_SECRET` automáticamente.
5. Con HTTPS la cámara del escáner funciona en cualquier celular.

> Importante: la app **debe** conectarse como `app_user`. El propietario de la base ignora RLS.

## Estructura
```
migrations/        SQL versionado (0001…0007): esquema, RLS, triggers, funciones
scripts/           migrate, seed, app-role, e2e
src/lib/           lógica de negocio (auth, admin, comercio, cliente, sellos, QR, vencimientos)
src/app/api/       endpoints (todos validan en el servidor)
src/app/admin|panel|cuenta|c|ingresar/   pantallas por rol
test/              pruebas automáticas
```

## Límites conocidos y próximos pasos sugeridos
- Imágenes guardadas en la base (≤500 KB); migrar a Supabase Storage/S3 al crecer (la subida está aislada en `uploadAsset`).
- Cliente con celular + PIN; agregar OTP por WhatsApp/SMS cuando se justifique el costo.
- Pagos registrados a mano; integrar una pasarela (Bancard, Pagopar) más adelante.
- Avisos solo dentro de la app; se puede sumar WhatsApp o email.
- La interfaz fue verificada por renderizado del servidor y pruebas de punta a punta, pero conviene una revisión visual en tus dispositivos reales.
