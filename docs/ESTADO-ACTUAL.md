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
- Verificado con sesión real: la revisión de anuncios funciona desde el servidor (Metrocuadrado, Fincaraíz y Ciencuadras). Código: `_shared/anuncios.ts`.
- NO probados con datos reales: marcar atendido, asignar inmueble y envío de opciones.
- 2-dic: retirados Fincaraíz 194525899 y Metrocuadrado 507-M6725968 y 507-M7230919; SIGUE publicado en venta Fincaraíz 194288347 (inmueble 279 en arriendo, 8 mensajes sin responder).
- Correo automático a clientes de leads APAGADO.

## Enlaces de anuncios y «Cuéntanos qué buscas» (publicado 2-dic, commit f40b6d2)
- Aplicados SQL `134` y `135` (cron `avisos-busqueda`, cada hora 8:20–18:20 Bogotá; apagar con `cron.unschedule`). Desplegadas `responder-lead`, `verificar-anuncios`, `registrar-lead`, `vista-previa-correos`, `enviar-avisos-busqueda` (sin JWT).
- Lector actualizado en «Vigilante de correos» (conserva sus funciones de diagnóstico). Simulación: Fincaraíz 137/137 con enlace; todos los portales 107/108. `completarEnlacesLeads` corrido una vez: 64 enviados, 1 sin enlace, 0 errores.
- Sugerencias usan datos del enlace y precio por la zona (`leads-datos.js`).
- Sin probar con datos reales: llenado del formulario desde `/busco/<token>` y envío de un aviso (no hay búsquedas guardadas; el cron respondió OK con 0 envíos). Probar desde un correo de pruebas guarda la búsqueda a nombre del cliente real: dar de baja antes de apagar el modo de pruebas. Texto de autorización por validar con abogado.

## Importar citas
- `importar-contacto.js` (.ics) y `sincronizacion/importar-calendar-y-bot.gs` traen nombre, celular y correo. Importador .ics no probado con un archivo real.
- Script nuevo pegado y guardado en Apps Script (2-dic). `PRUEBA_agendaEnSeco()`: Bogotá 46, Medellín 0, Barranquilla 19; 2 sin inmueble; 0 sin asesor. No se ha corrido `importarCitasAAgenda()`.
- Publicado 2-dic: casillas de la ventana de opciones y envío de prueba que no gasta el del interesado. Correo de opciones enviado en pruebas con sesión real (registrado como enviado; el lead quedó sin marcar).
- Ojo: el 2-dic solo 6 apartamentos en arriendo en Bogotá figuraban disponibles.

## Publicado 2-dic (tarde): Casos, Leads y WhatsApp
- Casos/asambleas: no se borró nada. La base entrega máximo 1.000 filas y Casos pedía los correos de más antiguo a más nuevo (1.571 activos): desde el 3-nov no se veía nada. Arreglado con `traer-todo.js`. Aparte: 99 de 154 correos de asamblea no dicen inmueble (caen en «Por clasificar»). «Asambleas» es una pestaña de Casos.
- Leads: filtro por ciudad, «WhatsApp Web» con saludo y «Escribir desde el sistema» (función `lead-whatsapp`, con JWT).
- WhatsApp: la IA atiende primero y no escribe números de asesores; «Disponible»; respaldo si nadie contesta (`whatsapp-respaldo`, cron cada 5 min, SQL `137`); reparto por tema (apagado); «Cargar las 5 plantillas de Meta»; «Escribir a un número». SQL `136` aplicado. Modo sigue «pruebas».
- Verificado: pruebas 104/104, build, funciones rechazan llamadas sin credencial. NO probado con Meta ni Claude reales.
- Quien da el teléfono de entrada sigue siendo el bot anterior (Apps Script) hasta pasar a «Bot nuevo».
- Falta cargar en Ajustes de WhatsApp: plantillas (botón y Guardar), números por ciudad, contabilidad y locativas, correo de asesores y responsables por tema; luego probar con el número de prueba.

## Casos: ver el pasado (publicado 2-dic)
- La vista normal de Casos ahora incluye lo de los últimos 3 meses (`casos-inmuebles.js`, `casos-panorama.js`). Probado con datos de ejemplo; 104/104 y build OK. Los correos archivados empiezan a finales de agosto de 2026.

## Salida a producción
- Plan y pruebas: `docs/PLAN-SALIDA-PRODUCCION.md`. Modo de pruebas de correo ACTIVO; WhatsApp en «pruebas»; Laura y Luisa sin acceso.
- Verificado 2-dic: aplicados SQL 084, 085, 092–096, 103, 110, 120–132; aplicado 133 (2-dic); NO aplicados 111 y 112. Verificación de correo en reservas: encendida. Cron: sin fallos en 7 días.
- Pruebas automáticas 95/95 y build OK (2-dic).

## Pendientes de producto
- Recordatorios de negociaciones; política de retención de datos; textos legales por validar con abogado.
- Códigos de portal: corregir anuncios; WhatsApp de la empresa en `contacto_empresa.whatsapp`.

## Reglas operativas
- No aplicar SQL, desplegar, push ni borrar sin autorización de Felipe. Commits de solo SQL/docs/funciones con `[skip netlify]`.
