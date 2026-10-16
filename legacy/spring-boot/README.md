# Referencia histórica: Spring Boot

El backend activo está en `backend/` y usa NestJS. Esta carpeta conserva el código Java, sus pruebas y los scripts anteriores como referencia para verificar la migración. No se compila ni se ejecuta en los flujos actuales de Docker, CI o desarrollo.

No ejecutar estos scripts desde esta ubicación ni usar el README histórico como instrucciones actuales. La base PostgreSQL fue migrada de forma incremental; regresar a Java requiere evaluar las migraciones nuevas y restaurar un respaldo compatible en otro entorno.
