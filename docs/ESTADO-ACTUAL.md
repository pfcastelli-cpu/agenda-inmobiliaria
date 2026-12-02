# Estado actual

Actualizado: 02-dic-2026. Detalle anterior: `docs/historico/ESTADO-2026-12-02-completo.md` (buscar por palabra clave, no leer entero).

## Carpetas y Git
- Unificado: lo publicado (módulo Casos, rama `casos-inmuebles`) + el trabajo local. Trabajar solo en `agenda-inmobiliaria`; no seguir editando en `agenda-inmobiliaria-casos` ni `agenda-chatgpt`.
- Git fallaba por `desktop.ini` que Google Drive crea dentro de `.git` (respaldo en `Documents/respaldo-git-desktop-ini-2026-12-02`). Si vuelve: la causa es que Drive sincroniza Documents.

## Publicado el 2-dic (con autorización de Felipe)
- Push a `main`, SQL `133` aplicado y 29 funciones desplegadas (incluidas las nuevas `responder-lead` y `verificar-anuncios`, ambas CON JWT), cada una con el `verify_jwt` que ya tenía.
- NO aplicado: SQL `112` (locativas; Felipe rechazó la migración el 2-dic, no reintentar sin que lo pida) ni `111` (necesita secreto, `recibir-pendiente-correo` y pegar los Apps Script; trae un cron que cierra entregas solo).
- El menú «Asambleas» abre **Casos**.

## Menú Leads
- Verificado con sesión real: la revisión de anuncios funciona desde el servidor (Metrocuadrado y Fincaraíz; Ciencuadras queda «sin comprobar»). Código: `_shared/anuncios.ts`.
- NO probados con datos reales: marcar atendido, asignar inmueble y envío de opciones.
- 2-dic: retirados Fincaraíz 194525899 y Metrocuadrado 507-M6725968 y 507-M7230919; SIGUE publicado en venta Fincaraíz 194288347 (inmueble 279 en arriendo, 8 mensajes sin responder).
- Correo automático a clientes de leads APAGADO.

## LOCAL sin publicar (2-dic, 95/95 y build OK)
- Sugerencias usan datos del enlace y precio por la zona (`leads-datos.js`).
- Enlace del anuncio: el lector ahora lo saca de Fincaraíz y Ciencuadras; Ciencuadras ya se puede comprobar (`anuncios.ts`, probado contra anuncios reales desde este PC, no desde Supabase). Falta: pegar `sincronizacion/lector-leads-gmail.gs` en «Vigilante de correos», correr `simularLectorLeadsGmail`/`simularLectorFincaRaiz` y una vez `completarEnlacesLeads` (después de desplegar `registrar-lead`). El HTML real del correo de Ciencuadras no se ha visto: lo confirma la simulación.
- «Cuéntanos qué buscas»: botón en el correo de opciones → `/busco/<token>` → autorización → aviso automático. Orden de salida: SQL `134` → push → desplegar `responder-lead`, `verificar-anuncios`, `registrar-lead`, `vista-previa-correos`, `enviar-avisos-busqueda` (sin JWT) → SQL `135` (cron). SQL 134/135 NO ejecutados nunca; texto de autorización por validar con abogado.

## Importar citas
- `importar-contacto.js` (.ics) y `sincronizacion/importar-calendar-y-bot.gs` traen nombre, celular y correo. Importador .ics no probado con un archivo real.
- Script nuevo pegado y guardado en Apps Script (2-dic). `PRUEBA_agendaEnSeco()`: Bogotá 46, Medellín 0, Barranquilla 19; 2 sin inmueble; 0 sin asesor. No se ha corrido `importarCitasAAgenda()`.
- Publicado 2-dic: casillas de la ventana de opciones y envío de prueba que no gasta el del interesado. Correo de opciones enviado en pruebas con sesión real (registrado como enviado; el lead quedó sin marcar).
- Ojo: el 2-dic solo 6 apartamentos en arriendo en Bogotá figuraban disponibles.

## Salida a producción
- Plan y pruebas: `docs/PLAN-SALIDA-PRODUCCION.md`. Modo de pruebas de correo ACTIVO; WhatsApp en «pruebas»; Laura y Luisa sin acceso.
- Verificado 2-dic: aplicados SQL 084, 085, 092–096, 103, 110, 120–132; aplicado 133 (2-dic); NO aplicados 111 y 112. Verificación de correo en reservas: encendida. Cron: sin fallos en 7 días.
- Pruebas automáticas 88/88 y build OK (2-dic).

## Pendientes de producto
- Envío periódico de avisos de inmuebles similares; recordatorios de negociaciones; política de retención de datos; textos legales por validar con abogado.
- Códigos de portal: corregir anuncios; WhatsApp de la empresa en `contacto_empresa.whatsapp`.

## Reglas operativas
- No aplicar SQL, desplegar, push ni borrar sin autorización de Felipe. Commits de solo SQL/docs/funciones con `[skip netlify]`.
