# Medición local de carga

Ejecutada el **28 de septiembre de 2026** en Windows, Node 24, NestJS y PostgreSQL 18 portátil, con pool de 10 conexiones. Generador y servidor en el mismo equipo. Es una prueba breve de regresión y orientación, no una certificación de capacidad.

| Comensales | Operadores adicionales | Duración | Solicitudes | Solicitudes/s | p50 | p95 | p99 | Errores HTTP / aserciones |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 50 | 2 | 30.01 s | 512 | 17.06 | 11.71 ms | 20.80 ms | 32.67 ms | 0 / 0 |
| 100 | 2 | 30.01 s | 1,016 | 33.86 | 9.39 ms | 15.44 ms | 20.30 ms | 0 / 0 |

El p95 menor de la segunda prueba puede reflejar cachés calientes y variación del equipo; no implica que más concurrencia mejore el rendimiento.

## Escenario reproducible

`scripts/load-test.mjs` limita el destino a localhost y exige NestJS en modo demo. Aumenta progresivamente clientes durante cinco segundos; cada uno consulta menú, crea sesión, envía un pedido y simula el pago. El 10% repite su clave de idempotencia y debe recibir el mismo pedido. Los comensales consultan únicamente sus propios pedidos cada cinco segundos, cocina cada cinco y administración cada quince.

Valida aislamiento de comensales/restaurante, ausencia de importes en cocina, cero duplicados y estados correctos. El umbral es p95 menor o igual a 500 ms y cero errores. Elimina solo sus pedidos etiquetados por UUID de ejecución y cierra sus sesiones de personal. Los números de pedido consumidos no se reutilizan.

```powershell
# Iniciar primero con scripts/Start-Split.ps1
$env:SPLIT_LOAD_USERS = '50'
$env:SPLIT_LOAD_SECONDS = '30'
npm run test:load
$env:SPLIT_LOAD_USERS = '100'
npm run test:load
Remove-Item Env:SPLIT_LOAD_USERS, Env:SPLIT_LOAD_SECONDS
```

Linux: `SPLIT_LOAD_USERS=50 SPLIT_LOAD_SECONDS=30 npm run test:load`. Evitar otras pruebas que alteren datos durante la medición. Los límites de solicitudes permanecen activos: más intensidad puede generar 429; modelar IP/restaurante sin quitar controles para mejorar cifras.

Evidencias completas locales, ignoradas por Git:

- `tmp/load-50-b3e193c7-ac15-401a-abb0-57782e6f4112.json`
- `tmp/load-100-72829a4d-bb83-47fe-b66e-db34a2d73f7e.json`

Se crearon y limpiaron 50 y 100 pedidos respectivamente. Otra prueba de integración verifica un historial de 221 pedidos, estadísticas completas y consultas acotadas, independientemente de la página visible.

## Interpretación

El objetivo de **500 usuarios registrados** describe cuentas almacenadas, no simultaneidad. Los escenarios ensayados funcionan localmente; no acreditan 500 comensales simultáneos ni 500 restaurantes.

Antes de dimensionar alojamiento, repetir allí con varios restaurantes, autenticación BCrypt, catálogo real, picos de cocina y duración sostenida. Medir CPU, memoria, latencia, pool de base y retraso de webhooks. `/api/metrics` requiere `METRICS_TOKEN`; el generador calcula percentiles. Configurar alertas y probar reinicio de procesos y restauración.

No se midieron latencias de pasarelas, TLS público, CDN, una jornada completa ni recursos en una máquina de nube concreta. Aquí se usa pago simulado; la integración separada verifica firmas, caída de proveedor y recuperación de worker mediante dobles de prueba y PostgreSQL real.
