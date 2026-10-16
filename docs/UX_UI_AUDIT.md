# Auditoría UX/UI

Actualizado: 16 de octubre de 2026. Revisión de componentes y estilos del repositorio, no una prueba moderada con comensales o restaurantes.

## Resultado

La experiencia está bien orientada a sus tres contextos: menú móvil para comensales, cocina de lectura rápida y administración de escritorio/tablet. El menú usa imágenes, categorías, precio y una acción primaria clara; el panel conserva estado, filtros y navegación consistente. Los cambios de esta entrega añaden un selector ES/EN compacto en el encabezado del menú, con estado visible y persistencia por sesión.

| Área | Hallazgo | Acción |
| --- | --- | --- |
| Idioma | Un comensal internacional no podía cambiar el idioma del menú | Selector ES/EN en la esquina superior derecha; catálogo, búsqueda, categorías, detalle y carrito usan el texto inglés disponible y muestran el español como respaldo |
| Tacto móvil | Los controles de cantidad, pago y navegación ya emplean objetivos cercanos o superiores a 44 px en móvil | El selector nuevo conserva controles diferenciables y foco visible; validar con dispositivos reales pequeños |
| Lectura | El menú combina texto breve, imágenes y precios sin jerarquía ambigua | Las traducciones son editables por restaurante para evitar traducciones erróneas en alérgenos o nombres propios |
| Accesibilidad | Hay navegación semántica, `aria-label` en controles gráficos, foco visible y `prefers-reduced-motion` | Ejecutar Lighthouse/axe con el dominio final y corregir cualquier contraste que resulte de colores personalizados |
| Errores | La aplicación informa desconexión, carrito persistente y estados de sesión | Mantener mensajes accionables y sin exponer detalles técnicos |
| Formularios | Longitudes, tipos y mensajes del servidor restringen datos inválidos | Hacer pruebas con dueños de restaurante: alta de producto, QR, pausar pedidos y recuperación de errores |

## Criterios antes de piloto

1. Probar diez menús reales en teléfonos Android/iPhone, tablet de cocina y una laptop administrativa.
2. Medir que un comensal encuentre un producto, agregue al carrito y entienda el precio/propina sin ayuda.
3. Revisar contraste de cada combinación de marca con WCAG 2.2 AA, incluidos estados hover, foco, agotado y errores.
4. Confirmar que las etiquetas en inglés de platos, alérgenos y descripciones sean revisadas por el restaurante; el respaldo en español evita una pantalla vacía si no hay traducción.
5. Probar teclado, lector de pantalla y aumento de texto al 200 % en las rutas de menú, cocina, acceso y checkout.
