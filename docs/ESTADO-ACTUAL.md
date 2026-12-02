# Estado actual

Actualizado: 02-dic-2026. Detalle anterior: `docs/historico/ESTADO-2026-12-02-completo.md` (buscar por palabra clave, no leer entero).

## Carpetas y Git
- Unificado: lo publicado (módulo Casos, rama `casos-inmuebles`) + el trabajo local. Trabajar solo en `agenda-inmobiliaria`; no seguir editando en `agenda-inmobiliaria-casos` ni `agenda-chatgpt`.
- Git fallaba por `desktop.ini` que Google Drive crea dentro de `.git` (respaldo en `Documents/respaldo-git-desktop-ini-2026-12-02`). Si vuelve: la causa es que Drive sincroniza Documents.

## Pendiente de publicar (requiere permiso de Felipe, en este orden)
1. Push a `main` (Netlify).
2. SQL `133-leads-gestion.sql` (acciones del menú Leads). Opcionales aparte: `111` y `112` (Por atender desde correo y Locativas).
3. Desplegar CON JWT: `responder-lead` (nueva) y `vista-previa-correos`. Con `111`: `recibir-pendiente-correo` (`--no-verify-jwt`) + Apps Script `vigilante-correos.gs` y `vigilante-asambleas.gs`.
4. Las funciones de propietario toman el cambio de `bloqueCaptacion` (enlace de baja siempre) al redesplegarse.
- Decisión tomada al unificar: el menú «Asambleas» abre **Casos** (lo publicado), no «Por atender».

## Menú Leads (nuevo)
- `leads.js`, `leads-datos.js`, `leads.css`; vista de prueba `npm run dev` → `/leads-demo.html`. Probado con datos inventados; NO probado con sesión real, ni SQL 133 contra la base, ni envío real.
- Leads: registran en producción (`registrar-lead`, SQL 110, lectores Gmail cada 5 min). Correo a clientes APAGADO.
- Anuncios con error detectados 2-dic: ver el menú (el mayor: Fincaraíz 194288347 publicado en venta, inmueble 279 en arriendo).

## Salida a producción
- Plan y pruebas: `docs/PLAN-SALIDA-PRODUCCION.md`. Modo de pruebas de correo ACTIVO; WhatsApp en «pruebas»; Laura y Luisa sin acceso.
- Verificado 2-dic: aplicados SQL 084, 085, 092–096, 103, 110, 120–132; NO aplicados 111, 112, 133. Verificación de correo en reservas: encendida. Cron: sin fallos en 7 días.
- Pruebas automáticas 81/81 y build OK (2-dic).

## Pendientes de producto
- Envío periódico de avisos de inmuebles similares; recordatorios de negociaciones; política de retención de datos; textos legales por validar con abogado.
- Códigos de portal: corregir anuncios; WhatsApp de la empresa en `contacto_empresa.whatsapp`.

## Reglas operativas
- No aplicar SQL, desplegar, push ni borrar sin autorización de Felipe. Commits de solo SQL/docs/funciones con `[skip netlify]`.
