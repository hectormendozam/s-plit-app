# Migración a NestJS

Decisión autorizada: conservar Angular y PostgreSQL y reemplazar Spring Boot por NestJS/TypeScript. Se preservan el esquema, los identificadores, los hashes BCrypt y el contrato HTTP existente.

Estado al 28 de septiembre de 2026: migración implementada y ejecutada localmente. Backend NestJS 11 sobre Node 24; Angular 21 y PostgreSQL 18 se conservan. Se eligió SQL parametrizado con `pg` para mantener el esquema y las políticas RLS existentes sin introducir a la vez un cambio de ORM.

## Organización y refactorización

| Directorio | Responsabilidad |
| --- | --- |
| `backend/src/identity` | Sesiones BCrypt/cookie, identidad y guardas de acceso |
| `backend/src/restaurants` | Catálogo, mesas y personalización |
| `backend/src/orders` | Comensales, idempotencia, estados, lectura por lotes y estadísticas |
| `backend/src/billing` | Alta pendiente, plan, vigencia y renovación |
| `backend/src/payments` | Checkout, pasarelas, firma, bandeja persistente y conciliación |
| `backend/src/database` | Conexiones, transacciones RLS, migración y semillas |
| `backend/src/common` | Configuración, errores, límites y métricas |

Los controladores reciben DTO validados y delegan reglas en servicios; los repositorios agrupan consultas. El módulo de pagos separa creación de checkout, consulta al proveedor, confirmación y reintentos. El código del backend tiene formato verificable mediante Prettier y compilación TypeScript estricta.

Se eliminaron consultas por pedido: las partidas se obtienen por lotes. El historial tiene paginación y las estadísticas se calculan sobre el conjunto completo en PostgreSQL. La prueba con 221 pedidos exige un número acotado de consultas (máximo 15), independientemente del número de filas. La cocina conserva pedidos pagados sin terminar aunque sean de días anteriores.

En Angular se extrajeron autenticación/redirección y un planificador común de actualizaciones: pausa al ocultar la pestaña, evita solapamientos y espacia reintentos al fallar. Administración refresca cada 15 segundos. Se mantiene cocina y seguimiento activo a 5 segundos. Los módulos de cuenta/sitio comercial dejaron de entrar en el paquete inicial del comensal. El contexto de restaurante se actualiza con los datos aceptados por la pantalla, descartando respuestas antiguas.

## Compatibilidad de base y migraciones

1. Se archivó el código anterior en `legacy/spring-boot/`, sin usarlo en Docker ni en los iniciadores.
2. Antes de modificar la base local se creó una copia en frío, con PostgreSQL detenido, en `tmp/postgres-before-nest/`. Es una copia local ignorada por Git, no un respaldo externo ni una restauración probada.
3. `V1__schema.sql` y `V2__billing_and_payments.sql` se conservan sin cambios. El migrador valida sus CRC32 de Flyway antes de adoptarlas y registra checksums SHA-256 para las migraciones Nest.
4. `V3__nest_runtime.sql` agrega bandeja durable, leases de checkout, índices y ventanas compartidas de rate limit. El bloqueo asesor impide migraciones concurrentes; cada migración usa una transacción.
5. El propietario ejecuta la migración como proceso separado; la API usa `split_app` y rechaza SUPERUSER/BYPASSRLS. En Compose, la API no recibe las credenciales del propietario.
6. Se verificaron adopción de la base anterior y una base nueva con dos ejecuciones de migración/semilla. Las contraseñas, UUID, tokens de sesión e idempotencia de pedidos existentes siguen siendo compatibles.

No ejecutar Spring y Nest simultáneamente contra la misma base. Las migraciones ya aplicadas son inmutables: cualquier cambio de esquema nuevo debe usar V4 o posterior. Para una reversión real, detener escrituras y restaurar un respaldo verificado; volver a ejecutar Java no es un procedimiento de rollback probado.

## Pagos y recuperación

Checkout toma un bloqueo breve por restaurante, reserva un intento y libera la transacción antes de llamar a la pasarela. Stripe conserva una clave de idempotencia estable. Un resultado ambiguo de Mercado Pago permanece en revisión y bloquea intentos duplicados hasta conciliación.

Los webhooks firmados se persisten antes del HTTP 200. El worker reclama filas con `SKIP LOCKED`, lease de 60 segundos y token de propiedad; confirma con información de la API del proveedor, fuera de la transacción de aplicación. Los reintentos son acotados y los trabajos agotados quedan visibles. El administrador puede solicitar **Verificar estado** desde Mi cuenta sin crear otro cobro. Ver [PAYMENTS.md](PAYMENTS.md) para los límites de conciliación.

## Validación y operación

- 92 comprobaciones HTTP funcionales y 39 de seguridad.
- 8 pruebas unitarias de firmas, importes, guardas, redirecciones, rate limit compartido y rechazo de IP falsificada.
- 10 resultados de integración Node (incluye un contenedor con 8 subpruebas): migración nueva/repetida, RLS concurrente, facturación, proveedor simulado, recuperación de worker, aislamiento e historial mayor a 200 pedidos.
- 7 pruebas de presentación/CSV y compilaciones separadas del producto y la presentación.
- Carga breve de 50 y 100 comensales más dos operadores: [resultados y límites](LOAD_TEST.md).
- Iniciador local sin Java; Docker/CI actualizados. Contenedores y CI remoto pendientes de ejecución en un host disponible.

El objetivo inicial de 500 cuentas registradas no exige microservicios. El monolito permite aumentar recursos y luego réplicas con pool acotado, sesiones/rate limit compartidos y worker con reclamo exclusivo. Antes de dimensionar alojamiento, repetir carga en su infraestructura, con distribución real entre restaurantes, duración sostenida, latencias de red y métricas de CPU/memoria/base.

Los pagos reales requieren cuentas comerciales, credenciales y verificación en sandbox; la migración no activa cargos.
