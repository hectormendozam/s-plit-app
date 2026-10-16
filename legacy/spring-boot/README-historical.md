# S-plit

Prototipo SaaS con web comercial, alta de restaurantes, facturación del plan y pedidos individuales por QR. Mantiene el stack aprobado: **Java 21, Spring Boot 4.1, PostgreSQL 18, Angular 21/TypeScript, Docker y Linux**.

El plan confirmado cuesta **$10,000 MXN al registro, con el primer mes incluido; $1,500 MXN mensuales desde el segundo mes**. La renovación implementada es manual por checkout. Los adaptadores de Stripe (tarjeta/Apple Pay/Google Pay) y Mercado Pago están preparados, pero los cobros permanecen deshabilitados porque faltan las cuentas comerciales y la validación de sandbox. Consulta [pagos y activación](docs/PAYMENTS.md) y [auditoría de seguridad](docs/SECURITY_REVIEW.md).

## Probar en este equipo

En PowerShell, desde la carpeta del proyecto:

```powershell
$env:JAVA_HOME = 'D:\javajdk21'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\Start-Split.ps1
```

- Home: [http://127.0.0.1:4200](http://127.0.0.1:4200)
- Entrar a la demo: [http://127.0.0.1:4200/demo](http://127.0.0.1:4200/demo); abre administración con datos de ejemplo.
- Acceso con credenciales: [http://127.0.0.1:4200/iniciar-sesion](http://127.0.0.1:4200/iniciar-sesion)
- Cocina: [http://127.0.0.1:4200/cocina](http://127.0.0.1:4200/cocina), después de iniciar sesión.
- Registro: [http://127.0.0.1:4200/registro](http://127.0.0.1:4200/registro); crea una cuenta pendiente, sin cargos ni acceso operativo mientras no haya un pago verificado.
- Comensal: usa **Ver menú digital** en administración o abre el QR de una mesa. El enlace incluye el identificador opaco de esa mesa.

La instalación local preparada en `.tools/` contiene PostgreSQL portátil. Los datos sobreviven a los reinicios. El iniciador requiere `JAVA_HOME` apuntando al JDK 21, Node.js en PATH y dependencias instaladas. La primera carga de Angular puede tardar varios segundos.

Para recompilar la API y ejecutar sus pruebas antes de iniciar:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\Start-Split.ps1 -Build
```

Detener los servicios iniciados por el script sin borrar datos:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\Stop-Split.ps1
```

El parámetro `-Build` detiene únicamente la API registrada por el iniciador antes de reconstruir el JAR y vuelve a arrancarla, evitando sobrescribir un JAR en uso. No recompiles el JAR de otra forma mientras esa API siga ejecutándose. Para generar también los archivos de frontend: `npm run build`. Los registros están en `tmp/api.log`, `tmp/api-error.log`, `tmp/web.log` y `tmp/postgres.log`. Estos archivos, la base local y los cachés no se incluyen en Git.

## Probar desde un móvil

Conecta el móvil a la misma red del equipo. Abre la dirección **Network** que imprime Angular en `tmp/web.log`, por ejemplo `http://IP-DEL-EQUIPO:4200`. En **Mesas y QR**, cambia «Dirección de tu aplicación» por esa misma dirección y pulsa **Aplicar** antes de descargar el QR. `localhost` en un teléfono se refiere al propio teléfono.

Antes de iniciar la API para esa prueba, añade explícitamente el origen de la red local a `ALLOWED_ORIGINS`, por ejemplo `$env:ALLOWED_ORIGINS='http://127.0.0.1:4200,http://localhost:4200,http://192.168.100.74:4200'` sustituyendo la IP por la de tu equipo. Reinicia la API tras cambiarlo. No uses comodines. Las direcciones diferentes al dominio de la aplicación solo se admiten para QR en modo demo.

Si la red o el firewall del equipo bloquean el puerto 4200, no habrá acceso desde el móvil. El prototipo no modifica reglas del firewall. Para un piloto externo hace falta una dirección pública con HTTPS.

## Restaurantes y acceso de ejemplo

Con `DEMO_MODE=true`, se crea una única vez el catálogo y el historial de muestra de **Lumbre** y **Oliva**. El selector del panel cambia entre ellos. El botón «Explorar la demo» inicia una sesión de ejemplo exclusivamente en ese modo. La API usa `DEMO_MODE=false` por defecto; el iniciador local lo activa explícitamente.

| Rol | Correo | Contraseña de demostración |
| --- | --- | --- |
| Administración | `admin@split.demo` | `split-demo-2026` |
| Cocina | `cocina@split.demo` | `split-demo-2026` |

El restaurante se identifica al ingresar con `lumbre` u `oliva`. Los datos iniciales tienen la fecha de su creación; las cifras de «hoy» no inventan ventas al día siguiente. Los pedidos de demostración pendientes siguen visibles hasta completar el servicio.

**No hay cargos reales.** El checkout ofrece «Simular pago exitoso» y «Probar pago rechazado», sin capturar tarjetas. El simulador funciona en el servidor y está deshabilitado cuando `DEMO_MODE=false`.

## Recorrido incluido

1. **Comensal:** menú adaptable al móvil, categorías, búsqueda, detalles de producto, cantidades, carrito por pestaña/sesión de mesa, nombre, notas, propina opcional y seguimiento.
2. **Pago de prueba:** el servidor calcula precios y totales; permite simular rechazo y reintentar sin duplicar pedidos. Solo un pago confirmado habilita la preparación.
3. **Cocina:** columnas Nuevos, Preparando y Listos; notas, tiempo transcurrido, confirmación de entrega y aviso sonoro opcional. Consulta el servidor cada 5 segundos y recupera el estado persistente al reconectar.
4. **Administración:** resumen de ventas de hoy, gráfico horario, productos más pedidos, búsqueda y exportación CSV de pedidos, detalle y reembolso total simulado.
5. **Menú:** alta y edición de productos, precios, categorías, productos destacados y disponibilidad. Las fotografías incluidas son ejemplos seleccionables.
6. **Mesas y QR:** alta, edición, capacidad, pausa por mesa, código QR PNG descargable y enlace directo.
7. **Personalización:** nombre, frase, monograma, colores principal/fondo y vista previa. Los cambios se guardan por restaurante y se reflejan en el menú abierto durante la actualización periódica.
8. **Web comercial:** Home, Servicios, Precios y planes, Nosotros, registro, inicio de sesión y Mi cuenta; diseño adaptable y política/banner de cookies sin analítica ni publicidad activa.
9. **Facturación:** cuenta pendiente, importe inicial, vigencia y renovación por checkout. La presentación estática muestra un recorrido ficticio; la aplicación Java guarda cuentas reales locales con contraseña en hash y acceso operativo condicionado al pago.

El alcance inicial son pedidos y pagos **independientes por persona**. No se reparte una cuenta común entre personas.

## Ejecutar con Docker en otro equipo

Requiere Docker Engine/Desktop con Compose. No requiere instalar Java, Node ni PostgreSQL en el host.

```sh
cp .env.example .env
docker compose up --build -d
```

En PowerShell, usa `Copy-Item .env.example .env` en lugar de `cp` si lo prefieres. Este archivo de ejemplo habilita solo la demo local. No publiques sus contraseñas ni habilites cobros sin seguir `docs/PAYMENTS.md`.

Abre [http://localhost:4200](http://localhost:4200). PostgreSQL persiste en el volumen `postgres_data`. El proceso de entrada crea el rol restringido `split_app` y Flyway aplica el esquema. Solo el frontend expone un puerto del host; la API y la base se comunican por la red de Compose.

```sh
docker compose logs -f api
docker compose down
```

`docker compose down` conserva el volumen. Evita `down -v` si quieres mantener los datos.

Docker no estaba instalado en el equipo de construcción: se verificaron la API, PostgreSQL y Angular de forma local. La construcción de las imágenes queda pendiente de validación en un host Docker.

## Desarrollo

```sh
npm ci
npm start
npm run build
```

En otra terminal, con PostgreSQL ya configurado:

```sh
# Windows
backend\gradlew.bat -p backend test bootRun
# Linux/macOS
bash backend/gradlew -p backend test bootRun
```

Angular sirve `/api` a través del proxy hacia el puerto 8080. En Docker, Nginx cumple esa función. Las rutas de administración, cocina y comensal se cargan por separado.

| Variable de la API | Uso |
| --- | --- |
| `DATABASE_URL` | URL JDBC de PostgreSQL |
| `DATABASE_USER` / `DATABASE_PASSWORD` | Rol de ejecución, sin permisos de omitir RLS |
| `MIGRATION_USER` / `MIGRATION_PASSWORD` | Credenciales separadas para Flyway |
| `DEMO_MODE` | Semillas, entrada de ejemplo y pagos simulados; predeterminado `false`, iniciador local `true` |
| `COOKIE_SECURE` | Usar `true` al servir por HTTPS |
| `PORT` | Puerto de la API, 8080 por defecto |

Los valores locales de `.env.example` son exclusivos de la demo. La aplicación no depende de Supabase, Firebase ni servicios externos para almacenar pedidos.

## Modelo y aislamiento

- Monolito modular con una API Spring Boot y PostgreSQL; el navegador nunca se conecta directamente a la base.
- RLS obligatorio en productos, mesas, sesiones de comensal, pedidos, partidas e historial de eventos. Las claves foráneas compuestas incluyen el restaurante.
- `split_app` tiene `NOSUPERUSER` y `NOBYPASSRLS`. El contexto `app.tenant_id` se establece con `set_config(..., true)` dentro de cada transacción y se elimina al devolver la conexión al pool.
- Restaurantes, cuentas del personal y sesiones de autenticación son tablas de control; se accede a ellas desde el servidor con consultas explícitas. No están cubiertas por RLS y no se exponen como CRUD público. Para producción hay que revisar también los privilegios de esas tablas de control.
- La cookie de personal es HttpOnly, SameSite=Lax y dura 8 horas; Secure es obligatorio al habilitar pagos. La sesión guarda un hash del token. Los roles ADMIN/KITCHEN se verifican en el servidor. Las escrituras requieren un Origin de la lista exacta configurada; solo los webhooks firmados tienen una excepción.
- La sesión de comensal dura 4 horas y está ligada al restaurante y mesa; los pedidos requieren su token secreto. El QR identifica la mesa mediante un UUID opaco, pero no prueba presencia física.
- Las claves de idempotencia y el bloqueo por sesión evitan pedidos duplicados por reintentos concurrentes. Precios y nombres de productos se copian al pedido para preservar el historial.

Estados operativos: `PAYMENT_PENDING → SENT_TO_BAR → PREPARING → READY → COMPLETED`. `CANCELLED` cubre la cancelación con reembolso simulado. El pago se almacena por separado como `PENDING`, `FAILED`, `PAID` o `REFUNDED`. La confirmación y el paso a la bandeja de cocina se guardan en la misma transacción, con un evento de auditoría. El tablero recupera esa bandeja persistida mediante consultas periódicas.

## Verificación

```sh
npm run build
node scripts/test-api.mjs
node scripts/test-security.mjs
npm run test:presentation
```

La prueba HTTP exige que la API indique modo demo y realiza **92 comprobaciones**: permisos, origen, aislamiento por restaurante/comensal, cambio de restaurante entre pestañas, precios, cantidades, concurrencia, idempotencia, pago fallido/exitoso, transiciones, reembolso, disponibilidad y personalización. Genera únicamente pedidos de prueba identificados y guarda sus IDs en `tmp/api-test-orders.txt`.

Para verificar RLS directamente y limpiar solo esas órdenes de prueba en Windows:

```powershell
$jdbcJar = Get-ChildItem 'tmp\gradle-home\caches\modules-2\files-2.1\org.postgresql\postgresql' -Recurse -Filter '*.jar' | Select-Object -First 1 -ExpandProperty FullName
java --class-path $jdbcJar scripts/DatabaseChecks.java
```

Las **9 comprobaciones de base de datos** verifican rol restringido, denegación sin contexto, aislamiento de lectura/escritura, limpieza del contexto transaccional y claves foráneas entre restaurantes. También hay pruebas JUnit del flujo de estados. La configuración de GitHub Actions reproduce compilación y pruebas de integración; requiere subir el repositorio para ejecutar CI remoto.

Se agregaron **39 comprobaciones HTTP de seguridad**, pruebas de firmas/CSRF/importe/roles y un flujo completo de pagos con PostgreSQL y proveedores simulados. Para este último, con la base local activa:

```powershell
$env:SPLIT_PAYMENT_INTEGRATION = 'true'
backend\gradlew.bat --no-daemon --gradle-user-home tmp/gradle-home -p backend test --rerun-tasks
Remove-Item Env:SPLIT_PAYMENT_INTEGRATION
```

No se contactan pasarelas desde esa prueba. No ejecutar los scripts de fixtures contra una base comercial.

## Presentación privada para socios

Presentación publicada con acceso restringido: [Abrir S-plit](https://s-plit-presentacion.mendozamerinohector.chatgpt.site). El alojamiento verifica la identidad de los visitantes autorizados; no requiere que el equipo local permanezca encendido.

Hay una compilación independiente para mostrar las pantallas con datos ficticios:

```sh
npm run build:presentation
npm run test:presentation
node scripts/preview-presentation.mjs
```

Abre `http://127.0.0.1:4317`. Conserva las pantallas Angular de administración, cocina y comensal, pero reemplaza exclusivamente el transporte HTTP por un simulador en el navegador. No publica Spring Boot, PostgreSQL, credenciales ni datos locales. La política CSP de esta versión bloquea las conexiones de red desde la aplicación. Las fotos, fuentes y scripts son recursos estáticos del mismo sitio.

Los cambios se guardan en el navegador de cada visitante y se comparten entre sus pestañas del mismo origen. No se sincronizan entre dispositivos ni entre socios. Los ejemplos se renuevan cada día; el botón «Restablecer demo» permite reiniciar el recorrido. Ninguna acción genera cobros, solicitudes a cocina real o cambios en el SaaS local. Las seis pruebas de presentación comprueban ese recorrido, aislamiento local y ausencia de solicitudes externas.

Para preparar los archivos publicables: `npm run prepare:presentation`. Solo se copian recursos compilados a `showcase-site/public`; la identidad del sitio de Sites queda en `showcase-site/.openai/hosting.json`. Esa carpeta es una copia generada con repositorio propio, excluida del repositorio principal. El acceso privado lo controla Sites antes de servir el sitio; `noindex` es únicamente una indicación para buscadores, no una medida de autenticación. Esta variante no cambia la arquitectura Java/PostgreSQL del producto.

## Antes de un piloto comercial

Esta entrega es un prototipo operativo, no un SaaS listo para cobros reales. El registro, los adaptadores y la verificación de webhooks ya están implementados y probados con proveedores simulados; faltan las cuentas comerciales y pruebas end-to-end de sandbox, wallets y conciliación. También quedan onboarding comercial autoservicio, cargos recurrentes automáticos, reembolsos/disputas, alta de personal, verificación/recuperación de acceso, protección distribuida frente a abuso, fotografías/logos propios, HTTPS/secretos, alertas y respaldo con restauración probada. Los textos legales son preliminares: faltan identidad fiscal, contacto, IVA y condiciones finales de cancelación/soporte. Consulta los detalles en `docs/PAYMENTS.md` y `docs/SECURITY_REVIEW.md`.

No incluye POS, impresoras, inventario completo, reparto de una cuenta compartida, pagos offline ni una PWA instalable. La aplicación web ya funciona en móvil, tablet y computadora. La instalación PWA puede añadirse después; no se deben cachear confirmaciones de pago ni escrituras de pedidos.

Fotografías y tipografía de muestra: ver `ASSETS.md`. Las imágenes representan categorías; el restaurante deberá sustituirlas por fotografías de sus productos antes de publicar su menú.
