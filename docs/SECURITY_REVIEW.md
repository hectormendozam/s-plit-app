# Revisión de seguridad de S-plit

Actualizado: 16 de octubre de 2026. Alcance: migración Angular/NestJS, consultas PostgreSQL, RLS, rutas, formularios, pagos, configuración y dependencias npm. Es una revisión de código y pruebas locales; **no es una certificación OWASP, PCI ni una prueba de penetración del alojamiento**. Los cobros reales siguen deshabilitados.

## Resultado y cambios

- Se corrigió el acceso de cocina a datos administrativos: `/staff/data` ahora requiere ADMIN; `/staff/kitchen` solo devuelve datos operativos, sin catálogo, QR, importes ni propinas. La respuesta al cambiar estado también respeta esta limitación.
- Rutas Angular con guardas por sesión, rol y vigencia. NestJS tiene una guarda global que deniega rutas sin política explícita; cada endpoint declara acceso público o permisos de personal. La autorización efectiva reside en el servidor.
- Registro pendiente de pago: no puede activarse mediante campos `paid`, importes enviados por el cliente, URLs de retorno ni una cuenta creada por sí sola. RLS cubre nuevas cuentas de facturación, intentos y eventos.
- Cookie HttpOnly, SameSite=Lax para regresar desde checkout, Secure configurable y obligatorio en modo pagos. Sesiones con tokens aleatorios almacenados como hash; el login rota/revoca la sesión anterior del navegador y el logout la invalida.
- BCrypt coste 12, contraseña de al menos 12 caracteres y máximo 72 bytes; validación y longitudes en DTO. Login genérico y comparación BCrypt para usuarios inexistentes. Límites compartidos en PostgreSQL por IP/grupo de rutas, con expiración; funcionan entre réplicas. El proxy se confía por IP/CIDR explícito y Nginx reemplaza cabeceras reenviadas. La prueba HTTP con dos instancias comprueba que falsificar `X-Forwarded-For` no evade el límite.
- Protección CSRF mediante allowlist exacta de Origin, incluyendo esquema; no se deriva del Host del cliente. Solo dos POST de webhooks están exentos de Origin y ambos exigen verificación criptográfica.
- JSON limitado a 64 KiB, incluso sin Content-Length; cabeceras acotadas, `no-store` para API, sin stack traces ni SQL en respuestas. Cabeceras CSP, framing, MIME y referrer en Nginx.
- Pasarelas y rutas externas constantes, timeouts, sin redirecciones HTTP automáticas; checkout únicamente hacia hosts HTTPS permitidos. Claves de pago solo en servidor.
- Precios, cuenta receptora, moneda e idempotencia calculados y verificados en servidor. Firmas HMAC con comparación constante, antigüedad limitada, lectura autoritativa de la API del proveedor y confirmación transaccional.
- Se corrigió el riesgo de desbordamiento de importes con un límite de pedido de $100,000 MXN antes de propina. Colores e imágenes se limitan a formatos/listas permitidos.
- CSV protege también fórmulas precedidas por espacios o caracteres de control. Los QR operativos solo pueden generarse para el origen de la aplicación; otras direcciones se permiten únicamente en demo para revisión móvil local.
- La demo deja de estar habilitada por defecto. Pagos y demo no pueden activarse juntos. `SPLIT_PRODUCTION=true` rechaza HTTP, cookies inseguras y credenciales locales predeterminadas.
- Checkout con reserva exclusiva y llamadas a proveedores fuera de transacciones. Webhooks persistidos antes del acuse, worker con lease/token y reintentos, y confirmación idempotente. Una respuesta ambigua no provoca otro cargo automático.
- El migrador usa credenciales separadas, checksums y bloqueo de ejecución concurrente. La API no ejecuta DDL y rechaza un rol que omita RLS. Métricas requieren un bearer secreto independiente; no aceptan la cookie de un restaurante como acceso global.
- La capa de validación rechaza campos no declarados. Los textos de catálogo, marca, registro y pedido bloquean controles invisibles y de dirección bidireccional; se mantienen límites de longitud, tipos y listas permitidas.
- Se añadieron traducciones inglesas opcionales por producto y marca. Angular interpola esos valores sin HTML dinámico. El menú de demostración tiene copia curada; el texto de un restaurante no se envía a un traductor externo.
- Se revocaron privilegios accidentales de `PUBLIC` para tablas y secuencias, y `split_app` no puede crear objetos en `public`. Las tablas con tenant mantienen RLS forzado. Identidad, resolución de restaurante, rutas de pago, ventana de límites y cola de webhooks son tablas de control: se acceden solo desde servicios NestJS porque resuelven o procesan contexto antes de conocer el tenant. El rol de aplicación no es superusuario ni puede omitir RLS.

## Matriz de rutas

| Ruta | Acceso y verificación |
| --- | --- |
| `/`, `/servicios`, `/precios`, `/nosotros`, `/cookies`, `/privacidad`, `/terminos` | Públicas; sin datos privados |
| `/registro`, `/iniciar-sesion` | Públicas; servidor valida datos, Origin y límites de intentos |
| `/cuenta`, `GET /api/account` | Sesión de personal válida, incluso si falta pago; no concede acceso operativo |
| `POST /api/account/checkout` | ADMIN autenticado; importe y periodo determinados en backend |
| `/api/account/payment-attempts`, `POST /api/account/payment-attempts/{id}/reconcile` | ADMIN; solo intentos propios, verificación sin crear cargos |
| `GET /api/staff/orders` | ADMIN vigente, paginación acotada y filtros parametrizados |
| `/resumen`, `/pedidos`, `/catalogo`, `/mesas`, `/personalizacion`; `GET /api/staff/data` | ADMIN y periodo vigente, o restaurante de demostración explícito |
| Escrituras de catálogo, mesas, tema y reembolso | ADMIN, sesión válida, restaurante de la sesión y vigencia; reembolso real todavía no implementado |
| `/cocina`, `GET /api/staff/kitchen`, cambio de estado | ADMIN o KITCHEN autenticado. Se mantiene disponible para terminar pedidos ya pagados aunque venza el plan; no permite preparar pedidos impagados |
| `GET /api/public/{slug}/menu`, `/payment-methods` | Públicas; menú del restaurante, sin credenciales. Sin vigencia se muestra el menú con pedidos pausados |
| Crear sesión de mesa | QR activo, restaurante vigente, Origin válido y límite de solicitudes |
| Crear/consultar/pagar pedidos | Token secreto de comensal, propiedad del pedido y tenant; no basta con conocer ID o QR |
| `POST /api/webhooks/stripe` | Firma del endpoint correcto, timestamp, cuenta, recurso, importe, moneda y test/live |
| `POST /api/webhooks/mercadopago` | Firma vinculada a recurso/solicitud, timestamp, consulta a API y verificación financiera |
| `/api/auth/demo`, `demo-payment` | Solo modo demo; no habilitados al conectar pagos |
| `GET /api/metrics` | Secreto de operaciones independiente; denegado si no se configuró |

Las mutaciones del personal y del cobro del plan incluyen el restaurante mostrado (`X-Split-Tenant`), y el backend rechaza cambios de cuenta ocurridos en otra pestaña. El servidor no toma este header como autorización: la identidad procede de la sesión.

## Inyección SQL y entradas

Las consultas de ejecución usan `pg` y placeholders `$1`, `$2`, etc. para slug, email, UUID, texto, fechas, importes y paginación. Los fragmentos dinámicos de filtros se seleccionan entre constantes; la búsqueda escapa comodines de LIKE. No se concatenan entradas de formularios en SQL. Identificadores de migraciones y limpieza de pruebas proceden de constantes o nombres aleatorios validados.

No se encontró una vía de inyección SQL en las entradas revisadas; la prueba con un slug de tipo `OR '1'='1` no autentica ni accede a otro restaurante. Esta conclusión se limita al código inspeccionado. PostgreSQL ejecuta el rol `split_app` sin SUPERUSER/BYPASSRLS y el contexto del restaurante se limita a la transacción.

Angular interpola/escapa el contenido de formularios; no hay `innerHTML`, evaluación de scripts ni bypass del sanitizador para esos datos. El catálogo solo admite claves de imágenes locales y colores hexadecimales. Texto con comillas o etiquetas no se convierte en SQL o HTML ejecutable; los campos conservan límites de tamaño. No hay recepción de archivos ni URLs remotas de imágenes en esta entrega.

## Cobertura de OWASP Top 10: 2025

| Categoría | Controles y pendiente relevante |
| --- | --- |
| A01 Broken Access Control | Autorización servidor, RLS forzado, IDs ligados a tenant/guest, permisos de cocina. Revisar privilegios de tablas de control en la infraestructura definitiva |
| A02 Security Misconfiguration | Demo/pagos apagados por defecto, guardas de producción, CSP y allowlist Origin. Terminar TLS/HSTS en el proxy HTTPS; no se habilita HSTS en el servidor HTTP local |
| A03 Software Supply Chain Failures | Lockfiles separados, `npm ci`, compilación y CI. Auditoría npm del backend sin vulnerabilidades reportadas el 28/09/2026. Faltan escaneo de imágenes y fijación por digest/SHA |
| A04 Cryptographic Failures | BCrypt, tokens aleatorios/hash, HMAC y comparación constante. Exige HTTPS para pagos; faltan operación del gestor de secretos, rotación y cifrado/respaldos de infraestructura |
| A05 Injection | SQL parametrizado, validación, escape Angular, restricciones de URL/imagen/color y CSV |
| A06 Insecure Design | Cuentas de cobro separadas, pago verificado, estado pendiente por defecto, límites monetarios. Faltan conciliación operativa, fraude avanzado, prueba de presencia física del QR y onboarding autoservicio |
| A07 Authentication Failures | Sesiones HttpOnly, invalidación, rate limit compartido, límites de contraseña. Faltan verificación de correo, recuperación, MFA y detección de abuso por cuenta |
| A08 Software or Data Integrity Failures | Webhooks firmados, recurso autoritativo, validación monetaria y deduplicación transaccional. Faltan prueba sandbox y automatización de conciliación/reembolsos/disputas |
| A09 Security Logging and Alerting Failures | Eventos persistidos de pedidos/pagos, errores inesperados con referencia, fallos de worker con código y métricas protegidas; sin cuerpos/tarjetas/claves/contraseñas. Falta ampliar auditoría de identidad y conectar alertas, centralización, retención y respuesta a incidentes |
| A10 Mishandling of Exceptional Conditions | Límites de cuerpo/aritmética, errores genéricos, rollback, timeouts, llamadas de red fuera de transacciones, cola durable y revisión ante respuesta ambigua. Probados caída de proveedor y recuperación de worker; faltan carga sostenida y fallos de infraestructura real |

Referencia: [OWASP Top 10:2025](https://top10.owasp.org/2025/).

## Evidencia reproducible

- 92 comprobaciones HTTP de pedidos, permisos, precios, concurrencia, estados y aislamiento (`scripts/test-api.mjs`).
- 39 comprobaciones HTTP adicionales de seguridad, registro inválido, roles, Origin, tamaño/codificación, pasarelas deshabilitadas y ausencia de datos financieros en cocina (`scripts/test-security.mjs`).
- 8 pruebas unitarias Node de firmas, redirecciones, importes, estados, prohibición de red dentro de transacciones, límites compartidos/IP falsificada y política de acceso por defecto.
- 10 resultados de integración Node con PostgreSQL (incluido un contenedor con 8 subpruebas): migración desde cero/repetida, aislamiento RLS concurrente, alta a $10,000, renovación a $1,500, firma/importe/moneda/receptor incorrectos, replay, caída del proveedor, recuperación de worker y estadísticas sobre más de 200 pedidos.
- Siete pruebas Node: seis de la presentación sin red y una de inyección de fórmulas en CSV.
- Carga local de 50 y 100 comensales más dos operadores, sin errores ni pedidos duplicados. Ver [resultados](LOAD_TEST.md); no acredita capacidad del despliegue final.
- Auditoría npm del backend: 0 vulnerabilidades reportadas al instalar dependencias el 28 de septiembre de 2026. No equivale a auditar contenedores o sistema operativo.

Ejecutar `npm run test:backend` y `npm run test:integration`. La integración exige PostgreSQL local; sus fixtures se eliminan por UUID/prefijo verificado y nunca invoca una pasarela real. La prueba de migración crea y elimina únicamente su base temporal aleatoria. El propietario se usa en preparación/limpieza de pruebas, nunca en las consultas de ejecución de la API.

## Antes de producción

Mantener `PAYMENTS_ENABLED=false` y `PAYMENTS_LIVE=false` hasta completar pruebas con cuentas reales de sandbox. Antes de clientes reales: resolver los pendientes de [pagos](PAYMENTS.md), completar el aviso de privacidad y contrato (hoy explícitamente preliminares), establecer retención/borrado de datos, verificar correo/recuperación, configurar secretos/TLS/alertas/respaldos y realizar pruebas independientes sobre el despliegue final. La presentación privada publicada contiene solo datos ficticios y no conecta con esta API.
