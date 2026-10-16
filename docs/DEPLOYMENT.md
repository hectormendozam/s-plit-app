# Despliegue seguro del MVP

Actualizado: 16 de octubre de 2026. Este documento es el diseño de despliegue; no publica la aplicación ni activa pagos.

## Recomendación para S-plit

Para el MVP comercial elegiría **Render de pago + Render Postgres administrado, en la misma región, detrás de Cloudflare**. Es la mejor relación entre seguridad operativa, mantenimiento y capacidad para el objetivo actual: 500 usuarios registrados no justifican administrar un clúster ni una VPS propia. Render permite escalar servicios web y su base administrada ofrece respaldos, recuperación a un momento, alta disponibilidad, réplicas y pool de conexiones según el plan elegido. Revisa el plan concreto antes de contratar, porque estas capacidades y los límites dependen del nivel del servicio.

Usaría un dominio propio como `app.s-plit.mx`, HTTPS administrado por Cloudflare, una base privada sin dirección pública, y servicios separados para API, interfaz y migraciones. La aplicación debe seguir expuesta bajo **un solo origen** (`https://app.s-plit.mx`) para que las cookies de sesión, el control de Origin y los retornos de checkout no necesiten CORS permisivo.

No recomiendo una VPS para el primer servicio con pagos: obliga al equipo a hacerse responsable de parches de sistema, TLS, firewall, rotación de secretos, copias, restauración y observabilidad. Una VPS puede ser adecuada después si existe operación Linux continua y se prueba la recuperación. Railway es una alternativa rápida con PostgreSQL administrado y escalado, pero Render ofrece una ruta más clara para separar servicio, base, tareas y controles de recuperación. AWS App Runner + RDS es la opción preferible si un cliente exige IAM, red privada, auditoría y gobierno AWS; añade VPC, RDS, DNS, monitoreo y mayor coste operativo.

| Opción | Cuándo elegirla | Ventaja | Coste/riesgo operativo |
| --- | --- | --- | --- |
| Render + Render Postgres + Cloudflare | MVP y primeras ventas | Servicios administrados, escalado y base con recuperación | Bajo; comprobar plan, región y pruebas de restauración |
| Railway + Postgres administrado | Demostración o equipo que prioriza velocidad | Flujo Docker sencillo y despliegue rápido | Medio; validar respaldos, alertas y presupuesto antes de producción |
| AWS App Runner + RDS PostgreSQL | Requisito empresarial o crecimiento con equipo cloud | IAM, VPC, RDS y controles de gobierno | Alto; más componentes y configuración |
| Fly.io + Postgres administrado | Requisitos regionales específicos | Red privada y despliegue cercano a la región | Medio; operación más técnica |
| VPS | Solo con operación Linux madura | Control y precio inicial | Alto; no es la opción prudente para pagos al inicio |

Fuentes de capacidad: [Render: escalado](https://render.com/docs/scaling), [Render Postgres](https://render.com/docs/postgresql), [Railway: despliegue de PostgreSQL](https://docs.railway.com/guides/postgresql), [AWS App Runner](https://docs.aws.amazon.com/apprunner/latest/dg/what-is-apprunner.html).

## Arquitectura objetivo

```text
Navegador
   │ HTTPS, WAF, DNS y TLS
Cloudflare
   │
S-plit web / proxy de mismo origen ───── API NestJS ───── PostgreSQL administrado privado
       │                                      │                    │
       └──── Angular estático                  ├── worker durable   └── respaldos y PITR
                                              └── Stripe / Mercado Pago
```

Provisiona cuentas separadas para producción y preproducción. La API usa `split_app`, sin `SUPERUSER` ni `BYPASSRLS`; las migraciones usan `split_owner` en una tarea puntual, nunca en el proceso web. Conserva la base y la API en la misma región y configura `DATABASE_SSL=true` con la CA del proveedor. Ningún secreto, puerto de PostgreSQL ni panel de métricas debe ser público.

## Cabeceras HTTP recomendadas

`infra/nginx.conf` contiene las cabeceras aplicables al contenedor actual. En el terminador HTTPS de producción añade:

```nginx
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; worker-src 'self' blob:" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "no-referrer" always;
add_header Permissions-Policy "accelerometer=(), autoplay=(), camera=(), geolocation=(), microphone=(), payment=(), usb=()" always;
add_header Cross-Origin-Opener-Policy "same-origin" always;
add_header Cross-Origin-Resource-Policy "same-origin" always;
add_header X-Frame-Options "DENY" always;
```

No habilites HSTS en HTTP local. No añadas `preload` hasta que todos los subdominios funcionen siempre con TLS. El `unsafe-inline` de estilos sigue siendo necesario por los estilos de componentes de Angular; no se permite `unsafe-eval` ni scripts externos. No uses `X-XSS-Protection`: es una cabecera obsoleta y puede introducir comportamiento inseguro.

## Lista de salida a producción

1. Crear cuentas empresariales de Stripe y Mercado Pago, usar sandbox y configurar las claves solo en el gestor de secretos del proveedor.
2. Configurar dominio, TLS, WAF/limitación de tasa en Cloudflare y orígenes exactos `PUBLIC_ORIGIN`/`ALLOWED_ORIGINS`.
3. Crear PostgreSQL administrado privado, roles separados, TLS, respaldo diario y una prueba documentada de restauración antes de recibir pagos.
4. Ejecutar migraciones como tarea previa de un solo uso, desplegar la API con `SPLIT_PRODUCTION=true`, `COOKIE_SECURE=true`, `DEMO_MODE=false`, `PAYMENTS_ENABLED=false` inicialmente y un `METRICS_TOKEN` rotado.
5. Configurar alertas de disponibilidad, errores 5xx, saturación de conexiones, cola de webhooks, uso de CPU/memoria y fallos de respaldo; enviar registros sin contraseñas, cookies, tarjetas ni payloads de pagos.
6. Verificar webhooks desde las consolas de sandbox, redirecciones de checkout, cookies HTTPS, CSP y las cabeceras con el dominio real. Activar pagos solo después de la aprobación comercial y las pruebas de extremo a extremo.
7. Definir retención de pedidos, privacidad, respuesta a incidentes, recuperación de cuenta y responsable de guardias antes de pilotar con restaurantes.

## Señales para escalar

Mide usuarios simultáneos, p95 de API, conexiones activas PostgreSQL, profundidad y edad de webhooks, errores de checkout, CPU/memoria y uso del pool. Amplía primero la instancia de API y el pool de base con mediciones; agrega réplicas de lectura o una cola dedicada cuando los datos muestren que se necesitan. Ejecutar varias réplicas de API es compatible con los límites compartidos y la cola durable ya almacenados en PostgreSQL, siempre que el pool total no supere los límites de la base.
