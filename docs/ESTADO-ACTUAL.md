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
- Plantillas de Meta cargadas (5, 2-dic, directo en la base). Falta en Ajustes de WhatsApp: números por ciudad, contabilidad y locativas, correo de asesores y responsables por tema; luego probar con el número de prueba.

## Casos: ver el pasado (publicado 2-dic)
- La vista normal de Casos ahora incluye lo de los últimos 3 meses (`casos-inmuebles.js`, `casos-panorama.js`). Probado con datos de ejemplo; 104/104 y build OK. Los correos archivados empiezan a finales de agosto de 2026.

## LOCAL sin publicar (2-dic, noche): Leads y puente con Calendar
- Leads: botón «Enviar correo para agendar» (`responder-lead` con `invitar`, sin desplegar), marcas «enviado» / «ya agendó», enlace de reserva en el mensaje de WhatsApp Web (`leads-invitacion.js`).
- `sincronizacion/puente-calendar.gs` (dos sentidos, cada 10 min) + ajuste del importador: pegar ambos en «SEDI A SUPABASE», quitar `IMPORTAR_DESDE` o poner hoy, `PRUEBA_puenteEnSeco()` → `puenteCalendar()` → `activarPuente()`. No instalado. Los bloqueos de Calendar sin datos de cliente ni inmueble no se importan.
- Número 3CX (304 330 9619) cargado en las 9 ciudades de WhatsApp; mostrarlo una sola vez requiere redesplegar `whatsapp-webhook` y `whatsapp-respaldo`.
- 108/108 y build OK; Leads probado solo en `leads-demo.html`.

## LOCAL sin publicar (2-dic, noche): arreglos de Casos
- Cartas con botones claros, datos editables (vencimiento tomado de `agenda_arrendatarios`) y asuntos nuevos. Terminaciones muestran lo ya escrito según correos (`casos-evidencia.js`); el estado lo cambia la persona.
- Asambleas: citación con 2.ª convocatoria en el encabezado, correos ligados por nombre del edificio, no se autocierran con convocatoria pendiente (`casos-asamblea.js`). Sedi: solo 5 temas, 30 días, agrupado (`casos-sedi-correos.js`).
- Falta con permiso: push; desplegar `avisar-sync-sedi`; pegar `archivo-correos-inmuebles.gs`; corregir en la base los correos Cavipetrol (27-28 nov) puestos en 518 (son del 253); reabrir el caso Cavipetrol (botón en pantalla).
- 113/113 y build OK; pantallas probadas solo con datos inventados.

## Publicado 3-dic: alerta de cliente molesto en WhatsApp (commit ee73d70, autorizado por Felipe)
- `_shared/wa-molestia.ts`: marca «requiere atención» por «nadie me responde» o molestia en cualquier modo; va primero y manda correo (asesor asignado o «correo de asesores»). No escribe al cliente. `whatsapp-webhook` desplegada (sin JWT; sin firma responde 401). Incluyó mostrar una sola vez el número repetido en el webhook (`whatsapp-respaldo` NO redesplegada).
- «correo de asesores» ya lleno (3-dic). Sin ver aún con un mensaje real; no marca hacia atrás.
- 3-dic (LOCAL, sin desplegar): avisos de cliente molesto por tema: comercial (arrendar/comprar/consignar) -> correo comercial de la ciudad del inmueble (`contactos.correos_comerciales`: Bogotá/Chía/Funza/La Calera/Mosquera = asesor1@, Barranquilla/Puerto Colombia/Soledad = asesorbqa@, Medellín = publicidad@); otro tema o sin clasificar -> `correo_solicitudes` (solicitudes@). Ya cargado en la base; falta desplegar `whatsapp-webhook` (sin JWT). Sin pantalla en Ajustes para editarlo.
- Revisión de 50 chats (3-dic): el bot anterior da la administración errada en muchos; sin corregir.

## Publicado 3-dic: reparaciones locativas
- Fecha: las nacidas de correos usan el primer correo («Reportado»); campos fecha de reporte / inicio / fin de obra. Las 40 de Sedi no traen correo: 14 muestran «Último correo de reparación» del inmueble (solo referencia) y 26 quedan «Sin fecha» (hay que anotarla).
- Póliza de hogar sale de `agenda_inmuebles.canon_tarifa_etiqueta` (premium/black/platino): alerta y casilla bloqueada.
- Botones Finalizar / Descartar / Reabrir y «Pasar este caso a Sedi» (las 38 de correo tienen `sincroniza_sedi=false`; la cola estaba vacía).
- `sql/138-casos-pasar-a-sedi.sql` APLICADO el 3-dic (encola «crear» al marcar y los cambios de fechas/pago/responsable). La cola se pasa a Sedi a mano o con Claude en Chrome; de Sedi hacia acá no hay sincronización de casos (carga única del 28-nov).
- 119/119 y build OK; pantalla probada solo con datos inventados.

## 3-dic (noche): WhatsApp, citas prioritarias y correos (código LOCAL sin publicar; SQL 139 YA APLICADO en producción)
- Publicado (commit 8a73104): IA se reactiva a los `reactivar_ia_minutos` (10), revisor solo corrige ortografía (`_shared/wa-revision.ts`) y botón «✨ Mejorar la redacción» (`whatsapp-redactar` modo `mejorar`).
- SQL 139 aplicado: umbrales de «alto valor» = 4.000.000 arriendo / 1.000.000.000 venta (Administración) y esos inmuebles son PRIORITARIOS: visita de 1 h (si no cabe, 30 min), traslado fijo de 15 min en vez de por distancia, sin tramos de 15 min, horas aunque ya tengan cita ese día. Función `agenda_inmueble_prioritario`; cambia `agenda_slot_disponible` y `agenda_sugerir_horarios_portal_base`. 13 inmuebles disponibles son prioritarios hoy.
- LOCAL sin publicar ni desplegar: enlace del aviso de molestia abre el chat exacto (`?vista=whatsapp&conv=`, `agenda-real.js` + `whatsapp-webhook`), voz del correo de cancelación (`notificar-cambio-cita`), «(visita de X min)» al elegir hora (`reservar.js`), texto de Administración.
- Pruebas de citas hechas con datos `[PRUEBA]` (todas canceladas): choques, traslado, reagendar, cancelar por enlace del cliente, captación, y correos a cliente + propietario + arrendatario en inmueble Rentando (127).
- El correo «Confirmación de su cita… #XXX» con «usted» NO sale de esta plataforma: es el sistema anterior (Apps Script/Calendar), aún activo.
- Pendiente: pruebas con ChatGPT, revisión por perfiles, y luego push + desplegar `whatsapp-webhook` y `notificar-cambio-cita` (Felipe pidió publicar solo tras probar; Netlify casi sin créditos).

## 4-dic: Luis Jiménez no veía horarios (código LOCAL sin publicar; `sql/140` YA APLICADO en producción)
- Causa: `agenda_asesores` solo la lee un administrador (RLS) y las funciones de horarios/crear cita eran SECURITY INVOKER; para un asesor la lista de asesores llegaba vacía. Reproducido simulando su sesión.
- `sql/140-agenda-propia-asesor.sql`: columna `permiso_asignar_citas` (planta = true), `agenda_validar_agenda_propia`, `agenda_sugerir_horarios_asesor` (la usa la agenda interna) y `agenda_crear_cita_interna` ahora SECURITY DEFINER con el permiso (un asesor solo se asigna a sí mismo). Admin/coordinador igual que antes.
- Front: casilla en Administración > asesor; botón «Restablecer horarios» en cada inmueble (reusa `agenda_actualizar_restriccion_inmueble`, ya borra `horario_por_dia`). Front publicado (bf47f09). `sql/141-crear-cita-asesor.sql` APLICADO: «Nueva visita» usa `agenda_crear_cita` (no la «interna»), también pasó a SECURITY DEFINER con el permiso; simulado con rollback: Luis crea su cita y no puede crearla a Laura.
- HALLAZGO probado como Luis (rollback): mover y cancelar su propia cita «funcionan» pero NO cambian nada (la política `citas_edicion` frena el UPDATE en silencio; la app manda solicitante=null). Captación tampoco le devuelve horarios.
- `sql/142-asesor-mover-cancelar-captacion.sql` APLICADO en producción: mover/cancelar/permiso en SECURITY DEFINER (el asesor se identifica por su sesión) + `agenda_sugerir_horarios_captacion_ciudad_asesor`. Probado con rollback: Luis mueve y cancela lo suyo, no puede cancelar lo de Laura, el administrador igual que antes y la captación le devuelve horarios suyos. `captacion-horarios.js` (LOCAL, sin commit) ya llama a la función nueva. Quedan además versiones viejas sin uso de `agenda_crear_cita_interna` (14 args).

## Salida a producción
- Paralelo con Calendar: solo va de Calendar a la plataforma. La copia horaria (`importarCitasCalendar`) es anónima, para informes, y NO bloquea horarios; `importarCitasAAgenda()` trae citas completas y no tiene activador. Si se mueve en la plataforma una cita importada, el importador la devuelve a la hora de Calendar. No quitar una ciudad de `CALENDARIOS` (cancelaría sus citas futuras importadas).
- Plan y pruebas: `docs/PLAN-SALIDA-PRODUCCION.md`. Modo de pruebas de correo ACTIVO; WhatsApp en «pruebas»; Laura y Luisa sin acceso.
- Verificado 2-dic: aplicados SQL 084, 085, 092–096, 103, 110, 120–132; aplicado 133 (2-dic); NO aplicados 111 y 112. Verificación de correo en reservas: encendida. Cron: sin fallos en 7 días.
- Pruebas automáticas 95/95 y build OK (2-dic).

## Pendientes de producto
- Recordatorios de negociaciones; política de retención de datos; textos legales por validar con abogado.
- Códigos de portal: corregir anuncios; WhatsApp de la empresa en `contacto_empresa.whatsapp`.

## Reglas operativas
- No aplicar SQL, desplegar, push ni borrar sin autorización de Felipe. Commits de solo SQL/docs/funciones con `[skip netlify]`.

## 7-dic: WhatsApp (pendiente de desplegar/aplicar)
- Error «non-2xx» al enviar: `whatsapp-enviar` responde 400 si el interruptor está en modo «anterior». Plantillas ahora muestran el mensaje real.
- Ortografía: `corregirBasico` (mayúsculas, espacios, punto final) en `_shared/wa-revision.ts` y en `whatsapp-bandeja.js`; también con revisión IA apagada o caída.
- «Mejorar la redacción»: `conservaSentido` descarta mejoras que cambien cifras, enlaces, preguntas, negaciones o ideas.
- Tema resuelto: `whatsapp-webhook` limpia «Cliente molesto» al reabrir y la IA solo ve mensajes posteriores al último cierre. `sql/143` (aplicado) hace lo mismo al pulsar Resuelta.
- 7-dic: `whatsapp-redactar` y `whatsapp-webhook` desplegadas y sql/143 aplicado. Falta push del front (whatsapp-bandeja.js).
