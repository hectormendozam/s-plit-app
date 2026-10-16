# S-plit

SaaS web para restaurantes con pedidos y pagos individuales por QR, cocina, administración y sitio comercial. Stack vigente: **NestJS 11 + TypeScript + PostgreSQL 18 + Angular 21**, con **Node.js 24 LTS**, Docker y Linux. La base existente, identificadores, contraseñas BCrypt y contratos HTTP se conservan. Java queda como referencia en `legacy/spring-boot/`.

Plan: **$10,000 MXN al registrarse, primer mes incluido; $1,500 MXN desde el segundo mes**. La renovación actual es manual por checkout. Hay adaptadores de Stripe (tarjeta/Apple Pay/Google Pay) y Mercado Pago; los pagos reales permanecen deshabilitados porque faltan cuentas comerciales y pruebas de sandbox.

## Probar en este equipo Windows

1. Comprueba que `node --version` muestre **v24** y abre PowerShell en el proyecto.
2. Instala dependencias una vez:

```powershell
Set-Location 'D:\Personal Projects\kiu-app'
npm ci
npm --prefix backend ci
```

3. Compila e inicia:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\Start-Split.ps1 -Build
```

El script inicia el PostgreSQL portátil preparado en `.tools/postgres/`, aplica las migraciones pendientes y arranca NestJS y Angular. Conserva los datos y solo inserta restaurantes de ejemplo si faltan. No necesita JDK ni Gradle. `-Build` recompila ambos proyectos y reinicia únicamente la API registrada por el iniciador; en los siguientes arranques puedes omitirlo si no cambió el código.

4. Abre [Home](http://127.0.0.1:4200) o [Explorar demo](http://127.0.0.1:4200/demo).

| Pantalla | Dirección / acceso |
| --- | --- |
| Administración | `/demo` abre una sesión de ejemplo y lleva a `/resumen` |
| Cocina | [http://127.0.0.1:4200/cocina](http://127.0.0.1:4200/cocina), después de iniciar sesión |
| Comensal | **Ver menú digital** o el QR de una mesa; el enlace incluye su identificador |
| Registro | `/registro`; crea una cuenta pendiente de pago, sin cobro ni operación |
| API | [http://127.0.0.1:8080/api/health](http://127.0.0.1:8080/api/health); debe indicar `backend: NestJS` |

Credenciales de demo: restaurante `lumbre` u `oliva`, correo `admin@split.demo` o `cocina@split.demo`, contraseña **`split-demo-2026`**. El iniciador activa explícitamente la demo y desactiva cobros. Las personalizaciones existentes se conservan; los pedidos de muestra antiguos no cuentan como ventas de hoy.

5. Detén los servicios sin borrar datos:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\Stop-Split.ps1
```

Registros en `tmp/api.log`, `tmp/api-error.log`, `tmp/web.log` y `tmp/postgres.log`. Los procesos se identifican por PID y fecha de inicio. `.tools/`, `tmp/`, `.env` y dependencias se excluyen de Git.

## Otro equipo: Docker Compose

```sh
cp .env.example .env
docker compose up --build -d
docker compose logs -f api
```

En PowerShell puedes usar `Copy-Item .env.example .env`. Abre `http://localhost:4200`. Es una demo local con credenciales de desarrollo.

Compose arranca PostgreSQL, ejecuta `migrate` una vez con el propietario del esquema y luego inicia la API con `split_app`, sin credenciales de migración. Nginx sirve Angular y `/api` bajo el mismo origen. Solo se publica el puerto web; la base está en una red interna. La API tiene salida hacia las pasarelas. Se confía exclusivamente en la IP del proxy y Nginx reemplaza `X-Forwarded-For`.

`docker compose down` conserva el volumen; `down -v` lo elimina. Docker no está instalado en este equipo: **no se verificó aquí la construcción/ejecución de contenedores**. CI incorpora esa comprobación.

## Desarrollo con PostgreSQL separado

Requiere Node 24 y PostgreSQL 18. Provisiona la base `split`, el propietario `split_owner` y `split_app` sin SUPERUSER/BYPASSRLS. Para desarrollo local, si ya existe el propietario, `npm --prefix backend run db:setup` crea la base y el rol de ejecución que falten, conservando las contraseñas existentes. En producción usa la administración de la base.

```sh
npm ci
npm --prefix backend ci
npm run build:api
npm --prefix backend run db:migrate
# Solo en desarrollo con DEMO_MODE=true:
npm --prefix backend run db:seed
npm --prefix backend start
```

En otra terminal: `npm start`. Para recompilar el backend al editarlo: `npm --prefix backend run dev:build` y `npm --prefix backend run dev:serve` en terminales separadas. Se ejecuta JavaScript compilado con metadatos de decoradores de Nest. Las variables se leen del entorno del proceso; el iniciador no carga `.env` automáticamente. Compose sí utiliza `.env`.

| Variable | Uso |
| --- | --- |
| `DATABASE_URL` | `postgresql://127.0.0.1:54329/split` por defecto, sin usuario/contraseña en la URL |
| `DATABASE_USER`, `DATABASE_PASSWORD` | Rol de ejecución restringido |
| `MIGRATION_USER`, `MIGRATION_PASSWORD` | Solo provisión y migraciones; no entregarlas a la API en producción |
| `DATABASE_SSL` | `true` para TLS PostgreSQL con certificado verificado; instalar la CA necesaria |
| `DB_POOL_SIZE` | 10 conexiones por instancia por defecto |
| `PUBLIC_ORIGIN`, `ALLOWED_ORIGINS` | Origen y lista exacta de orígenes autorizados |
| `HOST`, `PORT` | API local `127.0.0.1:8080`; Docker usa `0.0.0.0` |
| `TRUSTED_PROXIES` | IP/CIDR de proxies propios; vacío localmente |
| `RESTAURANT_TIMEZONE` | `America/Mexico_City` para estadísticas SQL |
| `METRICS_TOKEN` | Habilita `/api/metrics` solo con `Authorization: Bearer ...` |
| `DEMO_MODE` | Desactivado por defecto; iniciador local lo activa |
| `SPLIT_PRODUCTION`, `COOKIE_SECURE` | Producción exige HTTPS, cookies seguras y credenciales privadas |

Para probar desde un teléfono en la misma red, utiliza `http://IP-DEL-EQUIPO:4200`, agrega ese origen exacto a `ALLOWED_ORIGINS` antes de iniciar y configura esa dirección en **Mesas y QR**. `localhost` en el teléfono apunta al teléfono. El proyecto no modifica el firewall. Una prueba externa requiere alojamiento HTTPS.

## Arquitectura

Monolito modular: Angular se comunica por `/api` con NestJS; solo el servidor accede a PostgreSQL y las pasarelas. Comensal, cocina, administración y sitio comercial se cargan por separado.

```text
Angular ── Nginx / proxy local ── NestJS
                                 ├─ identity: sesiones y autorización
                                 ├─ restaurants: menú, mesas y marca
                                 ├─ orders: pedidos, estados e historial
                                 ├─ billing: alta, vigencia y renovación SaaS
                                 ├─ payments: checkout, firmas y conciliación
                                 └─ database / common: RLS, seguridad y métricas
                                      │                 │
                                  PostgreSQL        Stripe / Mercado Pago
                                  + cola durable ← webhooks firmados
```

- Transacciones con tenant fijado mediante `AsyncLocalStorage` y `set_config(...,true)`. RLS forzado en las tablas de dominio; la API rechaza roles que lo omitan. Identidad, enrutamiento y cola son tablas de control con acceso explícito desde servicios.
- Las rutas nuevas se deniegan hasta declarar su política. ADMIN/KITCHEN y vigencia se comprueban en NestJS; las guardas Angular complementan la navegación.
- Pedido: `PAYMENT_PENDING → SENT_TO_BAR → PREPARING → READY → COMPLETED`. Solo el pago confirmado permite preparar. Se conserva el formato Java de idempotencia.
- Historial paginado, máximo 200 por consulta, estadísticas SQL sobre todo el conjunto y lectura de partidas por lotes. No se consulta cada pedido por separado.
- Checkout con reserva breve en base y llamadas a pasarelas fuera de transacciones. Webhooks firmados persistidos antes de responder y worker con lease/reintentos; sin Redis en esta etapa.
- Cocina consulta cada 5 s; administración cada 15 s. El comensal actualiza estados activos cada 5 s, menú cada 30 s y pedidos inactivos cada 60 s. Pestañas ocultas pausan consultas; fallos espacian reintentos sin solaparlos.

Detalles: [Migración a NestJS](docs/MIGRATION_NESTJS.md).

## Verificación

```sh
npm run check
npm run build
npm run test:backend
npm run test:integration
npm run test:presentation
npm run build:presentation
# Con API local en modo demo:
npm run test:api
npm run test:security
npm run test:load
```

Integración requiere PostgreSQL local y credenciales del propietario para fixtures. Crea una base temporal de nombre aleatorio y restaurantes de prueba que se eliminan al finalizar. No ejecutar sobre datos comerciales. Las pruebas HTTP generan pedidos identificados y conservan sus IDs en `tmp/api-test-orders.txt`; la carga elimina solo sus pedidos etiquetados.

Validado: **92 comprobaciones HTTP funcionales, 39 de seguridad, 8 pruebas unitarias de backend, 10 resultados de integración (incluido el contenedor de subpruebas) y 7 pruebas de presentación/CSV**. [Carga local](docs/LOAD_TEST.md): 50 y 100 comensales concurrentes más dos operadores durante 30 s, sin errores. 500 usuarios registrados no equivalen a 500 simultáneos ni a una capacidad acreditada en producción.

CI reproduce los controles en Linux y añade construcción/arranque Docker; aún no se ejecutó remotamente. Formato: `npm --prefix backend run format:check` / `format`.

## Presentación y límites actuales

La presentación independiente se compila con `npm run build:presentation` y se abre con `node scripts/preview-presentation.mjs` en `http://127.0.0.1:4317`. Usa datos ficticios del navegador, sin API, base ni cobros. La presentación privada publicada anteriormente no cambia al compilar la API local. `npm run prepare:presentation` prepara la copia estática para una publicación posterior.

Antes de un piloto faltan cuentas y pruebas de sandbox/wallets, onboarding Connect/OAuth, renovación automática si se desea, sincronización de reembolsos/disputas, verificación/recuperación de correo, alta de personal, operación de secretos/TLS/alertas y respaldos con restauración probada. Los textos legales son preliminares y faltan datos fiscales/IVA/contactos. Consulta [pagos](docs/PAYMENTS.md), [seguridad](docs/SECURITY_REVIEW.md), [despliegue](docs/DEPLOYMENT.md) y [auditoría UX/UI](docs/UX_UI_AUDIT.md).

No incluye POS, impresoras, inventario completo, reparto de una cuenta común ni pagos offline. Fotografías y tipografía de ejemplo: [ASSETS.md](ASSETS.md).
