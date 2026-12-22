# Estado actual

Actualizado: 22-dic-2026. Detalle anterior: `docs/historico/ESTADO-2026-12-02-completo.md` (buscar por palabra clave, no leer entero).

## 18-dic: publicado WhatsApp, correos, calendario y avisos a asesores (autorizado por Felipe)
- SQL 144 y 145 ya estaban aplicados; se aplicaron 146 (cola de avisos a asesores) y 147 (reloj `avisos-asesor`, cada minuto). Siguen dormidos: no encolan nada hasta que WhatsApp esté en «nuevo», haya `plantilla_avisos_asesor` aprobada por Meta y el correo salga de modo pruebas.
- Funciones desplegadas: avisos-asesor, whatsapp-webhook, whatsapp-enviar, enviar-correo-cita, enviar-correo-propietario, enviar-encuesta-cliente, calendario-ics, recuperar-contrasena, recordar-cliente, gestion-accesos, marcar-inmueble-no-disponible, notificar-cambio-cita. Todas rechazan llamadas sin credencial.
- Front: pestañas con aspecto de botón y «Casos» ahora se llama «Trámites». Ensayo local: `npm run ensayo`.
- Meta (cuenta de WhatsApp «Patrimonios Inmobiliarios», id 1605200234111118, número +57 322 3134877): las 5 plantillas de la plataforma están ACTIVAS y son de categoría Utilidad. El 18-dic se creó `aviso_cita_asesor` (Utilidad, es_CO, 2 variables: {{1}} tipo de novedad, {{2}} horario) y quedó EN REVISIÓN. Cuando Meta la apruebe: guardar `plantilla_avisos_asesor='aviso_cita_asesor'` e `idioma_avisos_asesor='es_CO'` en `agenda_whatsapp_config`. Aun así los avisos no salen hasta pasar WhatsApp a «nuevo» y apagar `correo_modo_pruebas` (solo con orden de Felipe).
- Bandeja de WhatsApp (3d9b202): el selector de plantillas muestra el texto completo con los espacios resaltados. Las marcas «entregado/leído» no llegan fiables: el reenvío del Apps Script del bot anterior parece no pasar todos los avisos de estado de Meta (sin confirmar; falta ver su `doPost`). Se resuelve al apuntar Meta directo a Supabase.

### Orden de trabajo para salir (18-dic)
1. Meta aprueba `aviso_cita_asesor` → guardarla en la configuración (arriba).
2. Prueba real de WhatsApp: enviar una plantilla al número de pruebas (FC, ...3188) y revisar entregado/leído.
3. Prueba de punta a punta con alguien de fuera del equipo: reservar desde un celular, correo solo al buzón de pruebas, cancelar (citas con `es_prueba`).
4. Limpiar 5 fallos abiertos de la agenda; revisar 35 históricos con el mismo horario, 34 vínculos sin evento y 101 registros sin inmueble.
5. Capacitación (1 h) y una semana de práctica solo con datos [PRUEBA]; asignar supervisor a cada asesor; confirmar primer ingreso de Laura y Luisa y suscripción al calendario.
6. Ensayar la vuelta atrás (anotar configuración previa de cada canal y versión publicada).
7. Día de salida (solo con orden de Felipe): apagar `correo_modo_pruebas`, WhatsApp «pruebas»→«nuevo» y apagar el bot anterior, `LEADS_ENVIAR_CORREO=si`, cambiar enlaces de la web y portales a citas.patrimonios.co.
8. Aparte: robot de SEDI para los cambios de publicación (usuario dedicado, dónde corre); renumerar `sql/150-sedi-api-vault.sql` a 151 antes de aplicarlo (la otra sesión de SEDI).
- Ojo: hay dos SQL con número 150 (`150-aviso-automatico-cambios` aplicado y `150-sedi-api-vault` de la sesión de SEDI, sin aplicar): renumerar el segundo a 151 antes de aplicarlo.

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

## LOCAL sin publicar (2-dic, noche): Leads y WhatsApp
- Leads: botón «Enviar correo para agendar» (`responder-lead` con `invitar`, sin desplegar), marcas «enviado» / «ya agendó», enlace de reserva en el mensaje de WhatsApp Web (`leads-invitacion.js`).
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

## 18-dic: cambios de publicación de propietarios (SQL 148 y 149 APLICADOS, front publicado en `main` (b691710) y función `avisar-cambio-publicacion` desplegada con JWT, todo con permiso de Felipe el 18-dic)
- Origen: una propietaria sacó una segunda alcoba y nadie actualizó el anuncio. Lo que ChatGPT dijo haber hecho (prototipo, extensión de Chrome, robot) NO existe en el proyecto; lo único comprobado es que SEDI tiene guardada la descripción del inmueble 691 (parques Cedro Golf).
- Hecho en local: `sql/149-cambios-publicacion.sql` (solicitudes, portales, historial, contactos autorizados como huella; reglas en la base), pestaña «Cambios de publicación» en Por atender (`cambios-publicacion.js`, `cambios-publicacion-logica.js`), función `avisar-cambio-publicacion` (con JWT, solo sintaxis revisada, sin Deno para tipos) y `docs/ROBOT-SEDI-PUBLICACIONES.md`.
- Probado: `laboratorio/cambios.test.mjs` (7, SQL 149 en base efímera) y `cambios-logica.test.mjs` (4); build OK. NO probado con red ni con la pantalla real.
- Aplicados el 18-dic: SQL 148 (informes) y 149 (tablas con RLS, funciones SECURITY DEFINER; sin filas aún). Pendiente: ver la pestaña con sesión real en citas.patrimonios.co y registrar una solicitud de prueba; el aviso al propietario no se ha enviado nunca (modo pruebas). Falta el robot (necesita pantalla de SEDI y usuario dedicado) y decidir de dónde salen los contactos autorizados del propietario (hoy se cargan a mano).
- Corrección 18-dic: SQL 150 aplicado (cron `avisar-cambios-publicacion` cada 5 min; exige ≥1 anuncio verificado) y función redesplegada con `--no-verify-jwt` (se autentica con el secreto `x-cron-secreto` o con JWT). El aviso al propietario es AUTOMÁTICO al quedar «verificada»; el botón de la pantalla solo adelanta/reenvía. La prueba del 691 se avisó con todos los portales en «no aplica» (error mío, ya imposible). Falta el robot de SEDI y conectar el bot de WhatsApp/correo para crear solicitudes.
- Reglas: se aprueba sola solo si el contacto está registrado y el cambio es de descripción o características; precio, fotos, estado y «otro» los valida una persona; no se avisa al propietario con portales sin verificar.

## Salida a producción
- Salida conjunta. Puente bidireccional activo desde el 15-dic según entrega anterior. SQL 144 aplicada. En SEDI A SUPABASE, Código.gs reúne importar-calendar-y-bot.gs, puente-calendar.gs y sincronizador-calendar.gs. IMPORTAR_DESDE quitada. Histórico 2026 +545 (860 a 1.405). Pruebas reales previas de creación, cambio y cancelación en ambos sentidos. No repetir la importación inicial ni reinstalar activadores del plan antiguo. Mantener el puente durante la transición.
- Consulta del 16-dic al 15-mar inclusive. Coinciden las 12 citas individuales por identificador, horario y asesor (10 en Bogotá, 2 en Barranquilla y 0 en Medellín). Se excluyen repeticiones detectadas, eventos de todo el día y pruebas de plataforma. Revisar 35 históricos con igual horario, 34 vínculos sin evento, una diferencia de duración y 101 registros sin inmueble identificado. Pendientes AVISO_CORREO, cuota diaria, validar y aplicar SQL 148, verificar duplicados con Luis, primeros ingresos y supervisores.
- SQL 145 aplicado en producción el 16-dic con permiso de Felipe. Patrimonios bloquea los lunes de 09:00 a 10:00 hora de Bogotá en todas las ciudades excepto festivos. Consulta posterior del 21-dic: 210 cruces en 70 inmuebles pasaron a 0, con 803 opciones restantes. Verificados los límites, el martes y la excepción del lunes festivo 11-ene-2027. Sin citas movidas. Correo en pruebas. El interruptor visual sigue local. Felipe excluyó la reserva antigua del alcance.
- Importador local de intereses. Al consultar había 60 filas pendientes (390 a 449), 48 con número interno, 11 sin código y una de portal. Códigos desconocidos quedan sin asignar con aviso en el registro. Con autorización posterior actualizar Código.gs completo, ejecutar PRUEBA_interesesEnSeco(), verificar cursor y recuentos, importar y comprobar. No se recuperaron filas reales en esta etapa.
- Local 16-dic. Cinco fallos abiertos en producción. Cuatro de red (latido, horarios, mantenimiento de soporte y vista previa) y una promesa rechazada sin contexto. Mejoras de diagnóstico, reintento único de consultas de horarios y vista previa, manejo de interrupciones en soporte y presencia. No dar por resueltos los históricos.
- WhatsApp 14:19 del 16-dic. La base confirma tipo template, identificador de Meta y fallo posterior. El código anterior confundía 131047 con 131049 y no conservaba el código. Cambios locales en whatsapp-enviar, whatsapp-webhook y bandeja para distinguirlos, indicar entrega o lectura, respetar destinos de prueba y advertir si falla el registro. Repetir con permiso y comprobar en el teléfono tras publicar.
- Solo local. Correo de citas, propietarios, cambios, cancelaciones por inmueble, encuestas y recordatorios sin salida al destinatario real por falta de buzón en pruebas. Revisar las demás funciones antes de ampliar el alcance. Avisos de cruces también en puenteRapido y sin marcar enviados si falla MailApp. Bitácora de borrado indica asesor asignado si no consta el calendario.
- SQL 148 local para informes. Estima personas por correo normalizado, después teléfono y finalmente token. Contactos compartidos o diferentes por visita pueden alterar el conteo. Validar antes de aplicar.
- 159/159 pruebas locales y compilación en memoria. Incluyen transporte simulado de Meta, estados por empresa, correo, cambios de citas y reversión en base efímera. No equivalen al recorrido público completo. Pendientes pruebas con red y ensayo de recuperación del servicio. Mensajes y producción sin cambios en esta revisión.
- Plan y pruebas: `docs/PLAN-SALIDA-PRODUCCION.md`. Modo de pruebas de correo ACTIVO; WhatsApp en «pruebas» al consultar el 16-dic, cinco plantillas y un número de prueba. Laura y Luisa con cuentas activas vinculadas y perfil Asesor (16-dic). Invitaciones reenviadas el 16-dic a las 13:54 y 13:55. Bitácora verificada con los correos reales de ambas y modo general de pruebas activo. Pendientes recepción, primer ingreso y suscripción en los teléfonos.
- Verificado 2-dic: aplicados SQL 084, 085, 092–096, 103, 110, 120–132; aplicado 133 (2-dic); NO aplicados 111 y 112. Verificación de correo en reservas: encendida. Cron: sin fallos en 7 días.
- Pruebas automáticas 95/95 y build OK (2-dic).

## Calendario y WhatsApp de asesores (16-dic)
- Versión publicada, iPhone de Luis. Felipe confirmó que apareció la cita [PRUEBA], el cambio de 19:30 a 20:00 se vio tras refrescar manualmente y la cancelación de las 10:38 a. m. se reflejó automáticamente en unos 10 minutos. Una sola medición. Cita cancelada, sin borrar.
- Publicadas gestion-accesos y recuperar-contrasena el 16-dic. En Patrimonios solo invitaciones, recuperación y suscripción personal llegan al correo de acceso del equipo. La bienvenida incluye el calendario individual. Recuperación sin ensayo real. Solo local, pendiente publicar el botón Enviar suscripción y la actualización de calendario-ics que excluye pruebas y solicita alarma 30 min antes de las confirmadas en calendario individual. Pendiente probar la alarma y medir cambios de hora sin refrescar. Ocultar el calendario viejo si hay duplicados. El código de identificación de inspección sigue por correo.
- SQL 146 crea cola y campos por empresa. Sin plantilla queda apagada. Solo WhatsApp nuevo con correo fuera de pruebas y citas reales. Nueva para hoy, cambios, cancelación y reasignación. SQL 147 invoca avisos-asesor cada minuto si hay pendientes. No enviar automáticamente de nuevo si Meta no confirmó. Revisar fallido, procesando y omitido en agenda_avisos_asesor. Caducidad 30 min.
- Pendiente autorización de publicación, verificar celulares y obtener plantilla de Meta con dos parámetros de cuerpo (tipo de novedad y horario), por ejemplo «Agenda de citas. {{1}}. Horario: {{2}}. Consulta los detalles en tu agenda». Configurar plantilla_avisos_asesor e idioma_avisos_asesor en agenda_whatsapp_config solo tras validar. Orden 146, avisos-asesor, 147, interfaz. Sin prueba real de entrega ni activación. No reenviar credenciales de calendario por WhatsApp.

## API de SEDI → Supabase (21-dic; SQL 150–153 APLICADOS, funciones `sedi-consultar` (con JWT) y `sedi-sincronizar` (sin JWT, secreto de cron) DESPLEGADAS; código sin commit)
- Rutas habilitadas en SEDI (Panel de integraciones > ítem «OTROS», 6): inmueblesconsultar, inmueblespublicacionesconsultar, inmueblesdetalladoconsultar, tarifascomisionesconsultar, usosinmueblesconsultar y crm/asesoresconsultar. Siguen en 405: InmueblesDisponibles, InformeInmuebles, contratos, copropiedades, propietarios. Guía en Drive «API SEDI - token por pedido».
- Código: `_shared/sedi.ts` (cliente, token nuevo por pedido, lista blanca), `_shared/sedi-sync.ts` (sincronizador) y `sql/150-sedi-api-vault.sql` (credenciales en Vault por empresa). Pruebas `node --test tests/sedi-sync.test.mjs tests/sedi-cliente.test.mjs` con SEDI simulado. Nunca se guardan propietarios, cuentas bancarias, exarrendatarios ni datos de copropiedad.
- Espejo `sedi_inmuebles` (702 filas, SQL 151) + `sedi_sync_estado`. Reloj `sedi-sincronizar` cada 15 min (SQL 152): lista completa (702) y publicaciones (624) en cada corrida, detalle solo de lo nuevo/cambiado y de los 40 más antiguos (inventario completo en ~4 h). Si SEDI falla conserva lo anterior y registra el fallo. Apagar: `select cron.unschedule('sedi-sincronizar')`.
- ENCENDIDO el 21-dic (con autorización de Felipe): `sedi_sync_estado.aplicar_a_agenda=true` y `sedi_aplicar_a_agenda` (SQL 153) actualiza `agenda_inmuebles` tras cada corrida: 218 actualizados, 11 retirados, 0 creados en la primera. Reglas iguales a las de la hoja (estado «Arrendado/Vendido» → «Arrendado o Vendido»; `disponible` = Disponible/Rentando + algún código de portal; retirados: no vistos y sin códigos). Valor de administración = primer valor de fecha, NO la suma (la hoja sumaba las tres; Felipe decidió el 21-dic seguir a SEDI: cambió en 159 inmuebles). NUNCA toca `no_disponible_*`, horarios, tokens, `enlace_ciencuadras`. Apagar solo la agenda: `update sedi_sync_estado set aplicar_a_agenda=false`.
- Ciencuadras tiene dos códigos (SQL 154, APLICADO 21-dic): `codigo_ciencuadras` (tipo 155650-2) y `codigo_ciencuadras_id` (número interno, `CienCuadrasPropertyID` de SEDI; 78 en agenda, 81 en espejo). Se sincronizan juntos, `sedi_diferencias` compara ambos y tanto los leads de portales (`agenda_lead_registrar`) como el bot (`agenda_wa_buscar_inmuebles`) aceptan cualquiera como código de Ciencuadras.
- Hojas de Google (revisado 21-dic): solo la de INVENTARIO (`sincronizarInmuebles`) ya no hace falta; NO borrar todavía la de arrendados (`sincronizarArrendatarios` → `agenda_arrendatarios`, botón «Informar al arrendatario»; la leen también `vigilante-correos` y `archivo-correos`), ni la de contactos de leads. Al apagar el activador diario no apagar los del puente Calendar ni el de arrendatarios. Vuelta atrás: `docs/PLAN-VUELTA-ATRAS.md`. Capacitación: `docs/CAPACITACION-EQUIPO.md`.
- 21-dic: supervisores asignados a Laura, Luis y Luisa = Daniela Pulido, Gino Castelli y Felipe (9 filas en `agenda_asesor_supervisores`). 22-dic: creados los accesos de Ángela Perdomo (Administrador) y Diana, contabilidad (Coordinador), invitación enviada a su propio correo; Ángela quedó también como supervisora (3 filas). Fallos abiertos reales: 5 (JS_PROMESA_RECHAZADA 15-dic y 4 RED_NO_DISPONIBLE de nov-dic), más 3 de prueba. Bloqueos manuales: 29 (octubre), ninguno contradice a SEDI; botón «Reactivar» y alerta de inconsistencias ya existen en Informes. El 254 sigue bloqueado y SEDI ya lo muestra «Arrendado».
- Pendiente: el Apps Script diario de la hoja de inventario sigue activo y puede pisar estos campos; apagarlo cuando Felipe confirme (punto 7 del día de salida, junto con correo_modo_pruebas, WhatsApp «nuevo» y enlaces). Los 7 inmuebles 99xxxx (prueba) quedan como no vistos. Falta una pantalla del informe `sedi_diferencias`/`cruzar_portales`, revisar 388 y 391 (código FincaRaíz con formato UUID en SEDI) y el bloqueo manual del 254. Caminos futuros: contratos para Casos, leads hacia el CRM de SEDI.

## 22-dic: avisos de citas y bot (autorizado por Felipe; código SIN COMMIT)
- SQL 155 aplicado: correo al asesor por cita nueva, cambio, cancelación o reasignación; a las 6 p. m. su agenda del día siguiente y 1 h antes un recordatorio. Cliente y arrendatario: 2 h y 1 h antes (y el día anterior si ya confirmaron). Función `avisos-cita` (cron cada 2 min; apagar con `cron.unschedule('avisos-cita')`). Probado en red: correos de cita nueva y cancelada. Sin ver aún: recordatorios y resumen.
- Alarma del calendario del asesor: 1 h antes. Los tres asesores tienen permiso de crear, mover y cancelar lo suyo; la bitácora guarda quién y cuándo.
- Bot: `claude-haiku-5-5` razona por defecto y gastaba el cupo de la respuesta (salía cortada o vacía). Corregido con `_shared/claude.ts` en el bot y en filtrar-opiniones, redactar-respuesta-caso, revisar-redaccion-caso y whatsapp-redactar. Todas redesplegadas.
- Ensayo del bot sin escribir ni enviar: función `whatsapp-simular` (no incluye la clasificación ni el contexto del webhook).
- Por decidir: `radicacion_activa` envía el enlace para radicar solo, y la regla del negocio dice que se radica con un asesor.

## 22-dic 3:30 p. m.: SALIÓ A PRODUCCIÓN (orden de Felipe)
- `correo_modo_pruebas=false`, WhatsApp `modo='nuevo'`, secreto `LEADS_ENVIAR_CORREO=si` (solo leads que entren desde esa hora). Felipe eliminó antes los activadores viejos.
- Volver atrás: `docs/PLAN-VUELTA-ATRAS.md` (correo en pruebas; WhatsApp «anterior»; `npx supabase secrets set LEADS_ENVIAR_CORREO=no`; recrear activadores).
- WhatsApp confirmado 3:35 p. m.: el bot nuevo contestó y al celular llegó una sola respuesta (el viejo se calló).
- Falta confirmar: reserva real de una persona externa, primer lead con correo, recordatorio y resumen del asesor, cierre de las páginas viejas y de calendly, enlaces de web y portales.

## 22-dic 4 p. m.: bot con tuteo y aviso de «no disponible» (PUBLICADO con OK de Felipe)
- `whatsapp-webhook`, `whatsapp-respaldo` y `whatsapp-simular` desplegadas. Cambios SIN commit en `bot-prompt.ts`, `wa-atencion.ts`, `bot-ia.ts`, `whatsapp-webhook` y una prueba. Falta ver una conversación real después de publicar.
- Felipe cambió la regla de la organización: el WhatsApp tutea; correos y ayudas de redacción de asesores siguen en «usted».
- Inmueble 700: SEDI lo tiene «Arrendado» y sin portales, pero patrimonios.co lo sigue mostrando y su botón «Agenda cita» apunta al Google Calendar viejo.

## 22-dic: días cerrados (SQL 157 y 158 APLICADOS)
- Las páginas de reserva y del arrendatario ocultan esos días (`dias-cerrados.js`). Luis: almuerzo 12–1 lunes a viernes en `horario_semanal`.
- `agenda_dias_cerrados` (24 y 31-dic, 2026–2035) y `agenda_configuracion.cierra_festivos=true`; `agenda_dia_cerrado` entra en `agenda_cruza_reunion` y en el disparador de citas. Probado: 0 horas de visita y captación en esas fechas. Sin pantalla para editarlo. Sin commit.
- Agenda de Luis 23 y 26-dic comparada con «Citas Bogotá» de Google: coincide.

## 22-dic (tarde): preparación de la salida
- Lista de activadores a eliminar el día de salida, por cuenta, y horarios viejos de reservas: `docs/MANUAL-NO-BORRAR.md`. Las páginas viejas de Google Calendar (cuenta info@) se dejan sin horarios y con el enlace nuevo; Felipe no pidió el respaldo de confirmación automática.
- SQL 156 aplicado: `agenda_asesores.horario_semanal` (horario por día para visitas; manda sobre la ficha y «Mi disponibilidad»). Cargado a Luis, Laura y Luisa igual a las páginas viejas. Sin pantalla para editarlo. Quitar: `update agenda_asesores set horario_semanal = null`.
- Medellín: 0 inmuebles disponibles (de 4).
- Falta: eliminar envíos viejos, ingreso de Laura y Ángela, reserva de punta a punta con alguien externo, ver llegar un recordatorio y el resumen del asesor, y la orden de Felipe para pasar a real.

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
