# Pagos de S-plit

Estado de esta entrega: adaptadores implementados y comprobados con respuestas simuladas de los proveedores y PostgreSQL real. **No se han probado cargos en cuentas comerciales ni se han habilitado pagos reales.** El propietario todavía no dispone de cuentas comerciales. `PAYMENTS_ENABLED=false` es el valor predeterminado.

## Dos destinos de dinero

| Operación | Destinatario | Importe calculado por el servidor |
| --- | --- | --- |
| Alta de un restaurante | Cuenta comercial de S-plit | $10,000 MXN; incluye el primer mes |
| Renovación del plan | Cuenta comercial de S-plit | $1,500 MXN desde el segundo mes |
| Pedido de un comensal | Cuenta comercial del restaurante | Productos vigentes y propina elegida |

Los importes se almacenan en centavos enteros. No se acepta el importe, receptor, estado de pago ni URL de retorno enviados por el navegador. La mensualidad actual se **renueva manualmente por checkout**, desde siete días antes del vencimiento. No se han implementado débitos automáticos ni se anuncian como disponibles. Para automatizarlos habrá que incorporar Stripe Billing y sus eventos de factura, y Suscripciones de Mercado Pago con la autorización recurrente del dueño; la fecha del primer débito debe ser un mes después de la activación y nunca sumar $1,500 al registro.

## Recorrido implementado

1. `POST /api/auth/register` valida los datos, registra aceptación de condiciones con versión y fecha, crea un restaurante pausado y un administrador con contraseña BCrypt. Se abre una sesión, pero no se concede vigencia operativa.
2. `/cuenta` permite consultar el estado y pagar. Crear una cuenta no equivale a haber comprado un plan. No existen formularios de tarjeta en S-plit.
3. `/api/account/checkout` construye el importe de alta o renovación; `/api/public/{slug}/orders/{id}/checkout` valida sesión de comensal y propiedad del pedido. No permite pagar pedidos de otra persona.
4. El navegador redirige a Stripe Checkout o Mercado Pago Checkout Pro. Apple Pay y Google Pay se muestran en el checkout de Stripe cuando el dispositivo, navegador, país/cuenta y tarjeta sean compatibles.
5. El retorno a `/cuenta?pago=regreso` o al menú **no modifica ningún estado de pago**. La aplicación consulta el estado del servidor.
6. Un webhook firmado se guarda en una bandeja PostgreSQL antes del HTTP 200. Un worker lo contrasta con la API del proveedor; comprueba referencia, cuenta receptora, moneda, importe y modo test/live. También puede verificar una sesión Stripe conocida por solicitud del administrador. La confirmación y el envío a cocina, o ampliación de vigencia, son transaccionales e idempotentes. El retorno del navegador nunca confirma un cobro.

La cuenta del restaurante se utiliza mediante **Stripe Connect / direct charges** o mediante el token de su cuenta de Mercado Pago. S-plit no recibe el dinero de sus comensales y no cobra una comisión propia por transacción en esta implementación. Las comisiones de la pasarela se aplican según su contrato.

## Configuración cuando existan las cuentas

Primero realizar todo el proceso en el entorno de prueba de cada proveedor, en un backend con dominio HTTPS. El sitio estático de presentación no ejecuta NestJS, webhooks ni secretos; requiere alojamiento para Node 24/PostgreSQL y un dominio que sirva el frontend y `/api` bajo el mismo origen.

Variables de despliegue (solo servidor; introducir secretos en el gestor de secretos del alojamiento, nunca en el chat ni en Git):

| Variable | Uso |
| --- | --- |
| `PAYMENTS_ENABLED` | Activa los adaptadores; inicialmente `false` |
| `PAYMENTS_LIVE` | `false` para credenciales y recursos de prueba |
| `PUBLIC_ORIGIN` | Origen HTTPS exacto, sin ruta ni barra final |
| `ALLOWED_ORIGINS` | Orígenes autorizados, separados por coma, con esquema exacto |
| `COOKIE_SECURE` | Debe ser `true` cuando se habilitan pagos |
| `DEMO_MODE` | Debe ser `false` cuando se habilitan pagos |
| `SPLIT_PRODUCTION` | `true` en producción: rechaza demo, HTTP y contraseñas locales de base de datos |
| `STRIPE_SECRET_KEY` | Clave de servidor de la plataforma; el prefijo debe coincidir con test/live |
| `STRIPE_ACCOUNT_ID` | Cuenta comercial de S-plit |
| `STRIPE_WEBHOOK_SECRET` | Firma de eventos de la cuenta de S-plit |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | Firma del endpoint configurado para cuentas conectadas |
| `MP_ACCESS_TOKEN`, `MP_USER_ID` | Credencial y receptor de la cuenta S-plit |
| `MP_WEBHOOK_SECRET` | Firma configurada en la aplicación de Mercado Pago |
| `RESTAURANT_PAYMENT_ACCOUNTS` | Mapa privado por UUID de restaurante, descrito abajo |
| `COMMERCE_LAUNCH_APPROVED` | Debe activarse explícitamente antes de `PAYMENTS_LIVE=true`, tras completar los pendientes comerciales |

Contrato del mapa privado, **ejemplo sin secretos reales**:

```json
{
  "UUID_DEL_RESTAURANTE": {
    "stripeAccount": "acct_CUENTA_CONECTADA",
    "mercadoPagoToken": "TOKEN_OBTENIDO_CON_AUTORIZACION_DEL_RESTAURANTE",
    "mercadoPagoUser": "ID_NUMERICO_DEL_RESTAURANTE",
    "mercadoPagoWebhookSecret": "SECRETO_DEL_WEBHOOK_CORRESPONDIENTE"
  }
}
```

Actualmente la vinculación es una tarea privada del operador, previa autorización y verificación de titularidad. No hay pantalla OAuth/Connect autoservicio: el restaurante nunca puede cambiar el receptor enviando un ID al frontend. Para vender a escala, implementar onboarding Connect y OAuth de Mercado Pago, almacenamiento cifrado y rotación/renovación de tokens. No compartir la cuenta S-plit como cuenta receptora de restaurantes: la configuración lo rechaza.

### Stripe

- Registrar la plataforma, habilitar Connect y verificar cada restaurante conectado. La API comprueba el ID y `charges_enabled` de la cuenta antes de abrir el checkout.
- Configurar eventos `checkout.session.completed` y `checkout.session.async_payment_succeeded` hacia `https://DOMINIO/api/webhooks/stripe`, tanto para la plataforma como para las cuentas conectadas, con sus secretos correspondientes.
- Se usa API `2025-06-30.basil`, Checkout alojado, `mode=payment` y tarjetas. Las wallets disponibles se presentan en esa página, no mediante botones que simulen compatibilidad en S-plit.
- Probar las wallets con un dispositivo, navegador y tarjeta elegibles. Si después se cambia a formularios embebidos o Express Checkout, completar también el registro/verificación de dominio que exija esa integración.

### Mercado Pago

- Crear las cuentas, la aplicación y sus credenciales de prueba. Configurar Webhooks de pagos y su firma; la preferencia incluye `/api/webhooks/mercadopago?attempt=UUID` como destino de notificación.
- Se valida `x-signature` con `data.id`, `x-request-id` y timestamp; después se consulta `/v1/payments/{id}` con el token de la cuenta receptora. No se confía en el cuerpo de una notificación para marcar pagos.
- Probar alta de S-plit y un pedido real de sandbox en cuentas distintas. La preferencia excluye ticket/ATM y limita a un pago para no ofrecer pagos diferidos por efectivo en la operación inmediata de cocina.
- Esta versión integra Checkout Pro; Mercado Pago no se trata como un botón de Apple Pay o Google Pay. Su autorización recurrente sería un flujo adicional, aún pendiente.

## Tratamiento de incidencias y límites antes de cobrar

- Stripe usa una clave de idempotencia estable por intento. Un checkout abierto se reutiliza; la recuperación de sesiones vencidas aún exige conciliación por operador, no creación ciega de otro cobro.
- En Mercado Pago, la creación ambigua de una preferencia queda en `REVIEW`: no se repite una operación cuya respuesta se perdió. Un webhook firmado con pago aprobado y datos coincidentes puede confirmarla. Si no existe una notificación verificable, el operador debe revisar la cuenta del proveedor; no se crea otro cobro para resolver la incertidumbre.
- **Mi cuenta → Estado de los pagos** muestra los últimos 50 intentos. `Verificar estado` recupera eventos fallidos o consulta una sesión Stripe conocida, siempre del restaurante autenticado. No genera un checkout nuevo ni permite cambiar importes/receptores. Una respuesta perdida antes de conocer el ID del proveedor puede necesitar conciliación manual fuera del sistema.
- No se cambia de pasarela mientras exista un intento abierto. Una segunda transacción para un intento ya pagado genera una alerta de conciliación y no duplica pedidos o vigencias.
- Las firmas aceptan una ventana de cinco minutos. Un rechazo por tiempo requiere revisar sincronización del reloj y el reintento del proveedor; no desactivar la firma.
- Reembolsos reales, contracargos, disputas, cancelaciones y reconciliación de webhooks perdidos se gestionan aún en la pasarela y requieren incorporar su sincronización antes de un piloto. El botón de reembolso de demo no realiza un reembolso real.
- Ninguna llamada de red a pasarelas se ejecuta dentro de una transacción de PostgreSQL. Hay timeout de 15 segundos, respuesta máxima de 1 MiB y bloqueo por intento durante su creación. El worker usa reclamo con lease de 60 segundos y token; un proceso nuevo puede recuperar trabajos interrumpidos sin confirmar dos veces.
- La bandeja usa reintentos exponenciales con espera máxima de 5 minutos y hasta 12 ejecuciones antes de marcar `FAILED`. No almacena tarjetas ni el payload completo. Los fallos quedan en registros/métricas y en la cuenta del administrador; hace falta conectar alertas operativas en el alojamiento. La conciliación automática de pagos sin ningún webhook sigue pendiente.
- Faltan pruebas end-to-end de sandbox y wallets; aceptación PCI aplicable con el adquirente; facturación/IVA, razón social, contacto de privacidad, políticas finales de cancelación y soporte; recuperación/verificación de correo; alertas, respaldo y restauración.

## Fuentes técnicas

- [Stripe Checkout](https://docs.stripe.com/payments/checkout)
- [Métodos de pago admitidos en México](https://support.stripe.com/questions/supported-payment-methods-in-mexico?locale=en-GB)
- [Stripe Connect: cobros directos](https://docs.stripe.com/connect/direct-charges)
- [Verificar firmas de Stripe](https://docs.stripe.com/webhooks/signature)
- [Mercado Pago: crear preferencia](https://www.mercadopago.com.mx/developers/es/reference/online-payments/checkout-pro-preferences/create-preference/post)
- [Mercado Pago: webhooks](https://www.mercadopago.com.mx/developers/es/docs/checkout-pro/additional-content/your-integrations/notifications/webhooks)
- [Mercado Pago: suscripciones](https://www.mercadopago.com.mx/developers/es/reference/online-payments/subscriptions/create-preapproval/post)
