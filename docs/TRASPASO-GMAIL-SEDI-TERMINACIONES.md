# Traspaso: lectura de correos (Gmail API) + terminaciones de contrato en Sedi

Para pegar o adjuntar en el otro proyecto. Sin secretos: las llaves están en las propiedades del script de Apps Script, no aquí.

## 1. Qué se construyó
**Vigilante de correos** (Apps Script "Vigilante de correos", en la cuenta de Felipe). Lee SOLO LECTURA los buzones
solicitudes@, info@, soporte@, publicidad@, asesorbqa@ y asesor1@ (rechaza buzones de administradores), últimos 3 meses,
y anota en la hoja "Vigilante de correos — Patrimonios" (id `1-g1_qVrm4vm1PaHlux-SlEZJ-ZiP78_d0sA7yLqY0IM`):
- **Correos**: terminaciones, entregas, asambleas, captaciones (de quién, fecha, asunto, resumen, inmueble, contrato, enlace).
- **Hilos**: estado vigente de cada conversación leyendo TODO el historial (terminación solicitada, entrega programada,
  prórroga, entrega cancelada, entregado, fecha vigente, línea de tiempo). Columnas nuevas `ULTIMO MENSAJE DE`, `CAMBIO DE ESTADO EL`.
- **Cobertura** (mensajes vistos vs total por buzón) y **Busqueda** (`rastrearPalabra(buzon, texto)`).
- **Resumen diario 7 a. m.** (rehecho 23-oct): una línea por conversación, secciones SIN RESPUESTA NUESTRA / NOVEDADES 24 h /
  CAMBIOS DE ESTADO, con enlace a la fila de la hoja; si no hay nada no envía.
- Disparadores: corrida cada 15 min, latido cada hora (avisa si deja de correr >3 h), resumen diario.
- Gemini (clave compartida con el ruteador de info@; conviene una propia): 1 llamada por conversación, solo entrantes,
  12 por corrida y 150 por día, pausa 1 h si 429, modelo detectado con ListModels (el más barato "flash-lite").
- Archivos: `sincronizacion/vigilante-correos.gs`, `sincronizacion/LEEME-vigilante-correos.md`.
- Actualizar el código en Apps Script: copiar el archivo al portapapeles (PowerShell `Set-Clipboard`), en el editor Monaco
  `ctrl+a`, `ctrl+v`, verificar longitud/hash con `window.monaco.editor.getModels()[0].getValue()` y `ctrl+s`.
- Estado: desplegado y guardado el 23-oct-2026; el correo diario nuevo NO se ha visto con datos reales todavía.

**Skill reutilizable**: `.claude/skills/leer-correos-empresa-gmail-api/SKILL.md` (cuenta de servicio + delegación de todo el
dominio + `gmail.readonly`, código base JWT/token/llamadas, buenas prácticas, errores típicos). Copiar esa carpeta al otro
proyecto (`.claude/skills/`).

## 2. Cómo se accede a Gmail (resumen)
Cuenta de servicio `vigilante-correos@spartan-context-131023.iam.gserviceaccount.com` autorizada en admin.google.com →
Seguridad → Controles de API → Delegación en todo el dominio con el ámbito `https://www.googleapis.com/auth/gmail.readonly`.
Propiedades del script: `SA_EMAIL`, `SA_PRIVATE_KEY`, `BUZONES`, `GEMINI_API_KEY`, `HOJA_ARRENDADOS_ID`
(`11bwWCu-2H6gtPkRpiNWmqsjjwOmN-MNp3fjB434MouM`), opcionales `ALERTA_A`, `DESDE`, `GEMINI_MODELO`. Filtro de Gmail en el servidor
(palabras clave de terminación/entrega/asamblea/captación; excluye portales, citas, calendario, noreply, Sedi, paxzu).

## 3. Terminaciones de contrato en Sedi
Ruta: sedierp.com → Inmobiliaria → Terminaciones → Gestión de terminaciones (Felipe inicia sesión en Chrome; usar la extensión
Claude in Chrome). Campos obligatorios: contrato, solicitante, canal, causa, estado solicitud, fecha aviso, fecha entrega.

**Regla de Felipe**: una entrega es SEGURA solo si la fecha coincide (o está a ~5 días) con el vencimiento del contrato y el
aviso se dio a tiempo (contrato y Ley 820 de 2003: 3 meses). Si no coincide es un ACUERDO (entrega cuando haya nuevo
arrendatario) y no se carga como entrega segura. Al cargar un caso se adjunta SIEMPRE la carta/correo del arrendatario
(está en Drive, carpeta de contratos por ciudad y número de inmueble, subcarpeta "NO RENOVACION").

**Convenciones en Sedi**: acuerdo → Estado solicitud "Envio propuesta 1" + Observaciones que empiezan por ACUERDO/EXTEMPORANEO;
causa "Terminacion anticipada de contrato" cuando el aviso llegó tarde. Cada proceso lleva carta de aceptación y 3 seguimientos
(carta/correo del arrendatario, aceptación, carta al propietario "pendiente confirmar envío"). Límite ~400 caracteres por
seguimiento; los seguimientos NO se pueden borrar. Cada seguimiento pide confirmar con Aceptar y se guarda al instante; los
adjuntos se acumulan y se guardan con Guardar.

**Técnica para adjuntar PDF**: el formulario vive en un iframe del mismo origen; se sirve el PDF desde un servidor local
temporal (CORS abierto) y se asigna al input file por JavaScript.

**Exportar correos a PDF para adjuntar**: funciones del vigilante `exportarCorreosSedi`, `exportarHilosAPdf(buzon, consulta,
prefijo, maximo)`, `exportarCasosATexto`, `exportarAdjuntosCasos`, `exportarNoRenovaciones`, `exportarMirador`; guardan en la
carpeta de Drive "Correos para Sedi" (permiso de Drive ya autorizado).

**Casos cargados (22-oct-2026)**: procesos 8–12 Imoval XIII (CT-7990), Aquimin (CT-7933), Corales 2 Casa 97 (CT.B-310),
Tribeca 1301 (CT-7947), Kandinsky 503 (CT-7757); cerrado Versalles (CT-7983); 13 Montiel 501 (extemporáneo), 14 Molino 704
(extemporáneo), 15 Mirador 1003 (cambio de arrendatario), 16 Torres de la Cien 1204 (acuerdo, dic-2026), 17 Gutenberg 410
(prórroga, entrega 30/04/2027). Causa elegida a mano en Aquimin, Corales y Tribeca ("nuevas necesidades"): revisar.
En el proceso 10 quedaron 3 seguimientos de Montiel por error (con nota de corrección).

**Pendientes por decidir / sin confirmar**: Gutenberg 410 (CT-7636), Verona 170 (CT-7702, entrega 30/11/2026 por prórroga),
El Parque 182 (CT.B-316, siniestro/restitución legal), Isabella 703 (420, sin contrato en arrendados), Baleares 7 (CT-227, vence
31/10/2026, no renueva condicionado a reparaciones), Pontevedra IV 601 (CT-7803, aviso 22/10 para 31/01/2027), Mirador de San
Luis 1003 (CT-7709, pide 30/10 pero vence 31/05/2027), Trento 1203 (CT-7835), Oficina 311 Colina Office Park (CT-7874),
Florencia T7 205 e Ikebana locales 10/11 (no figuran en arrendados); por verificar Oasis 827 (CT.B-289) y Apolo 202 (CT-7901).
Falta verificar con los enviados de solicitudes@ que se avisó a propietario y arrendatario en cada caso.

**Errores del Cuadro de Entregas**: Prado Park es AP 630 (no 603); Vía al Cedro VI AP 415 es el inmueble 489 con contrato a
30/09/2027; Corales = COD 589; faltan en el Cuadro Baleares, Montiel, Molino, Pontevedra, Mirador, Torres de la Cien, Trento y
Oficina 311. La hoja de arrendados (InformeGeneralInmueblesArrendados) es muy confiable; el Cuadro era 100 % manual.

## 4. Pendientes de esta línea
- Ver el correo diario nuevo con datos reales (7 a. m.) y ajustar contenido/horario si hace falta.
- Clave de Gemini propia (otro proyecto) para no competir con el ruteador de info@.
- Cruzar Hilos con el Cuadro de Entregas y Sedi; decidir los casos pendientes de arriba.
- Conectar el vigilante a `agenda_pendientes` (origen `correo`) con aviso y escalamiento al coordinador/administrador.
- Vincular cuentas de asesores (`agenda_asesores.usuario_id`) para que los pendientes tengan responsable.

## 5. Reglas con Felipe
Español, pasos concretos, sin jerga. No borrar nada sin permiso. No decir que algo se probó con red real si no se probó.
No pegar secretos en el repo ni en chats. Los buzones de administradores no se leen.
