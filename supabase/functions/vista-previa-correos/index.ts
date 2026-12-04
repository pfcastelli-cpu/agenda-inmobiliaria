// Edge Function: vista-previa-correos
// Para el equipo de soporte de la plataforma (agenda_soporte_usuarios): devuelve el catálogo de correos que envía el sistema, armados
// con datos de ejemplo y con la marca de la empresa, para revisar su formato sin enviar nada ni tocar datos.
// OJO: los textos de ejemplo se escriben aquí a mano (los correos reales se arman dentro de cada función). Si cambias un correo real,
// actualiza también su muestra. Requiere sesión (JWT) de un usuario de soporte activo.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { bloqueCaptacion, marcaCorreo } from '../_shared/marca-correo.ts';
import { botonCorreo, botonesCorreo, correoBase, type BotonCorreo } from '../_shared/plantilla-correo.ts';
import { botonConfirmarAsistencia, correoVisita, enlaceVisita } from '../_shared/visita-correo.ts';
import { correoLead } from '../_shared/lead-correo.ts';
import { correoAlternativas, correoNuevos } from '../_shared/lead-opciones-correo.ts';
import { correoNegociacion, type TipoCorreoNegociacion } from '../_shared/negociacion-correo.ts';
import { construirHtml as htmlRadicacionCliente, htmlAsesor as htmlRadicacionAsesor } from '../_shared/radicacion-correo.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const SITIO = 'https://citas.patrimonios.co';
const P = 'margin:0 0 10px;text-align:justify';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = await admin.auth.getUser(jwt);
  if (!u?.user) return json({ ok: false, error: 'Sesión no válida.' }, 401);
  const { data: soporte } = await admin.from('agenda_soporte_usuarios').select('usuario_id').eq('usuario_id', u.user.id).eq('activo', true).maybeSingle();
  if (!soporte) return json({ ok: false, error: 'Solo para el equipo de soporte de la plataforma.' }, 403);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* sin cuerpo */ }
  const sel = 'empresa_id, imagen_correo_url, logo_url, color_principal, color_accion, contacto_empresa, correo_contacto, telefono, nombre_comercial, dominio_publico, plantilla_enlace_inmueble, correo_remitente_nombre, empresa:agenda_empresas(slug, nombre)';
  const consulta = admin.from('agenda_configuracion').select(sel);
  const { data: configs } = await (body.empresa_id ? consulta.eq('empresa_id', String(body.empresa_id)) : consulta).limit(20);
  const lista = (configs || []).map((c: Record<string, unknown>) => ({ id: c.empresa_id, nombre: String((c.empresa as Record<string, unknown> | null)?.nombre || c.nombre_comercial || 'Empresa') }));
  const config = (configs || [])[0];
  const marca = marcaCorreo(config);
  // Enlaces de ejemplo que SÍ funcionan: se usan datos de pruebas ([SIM]) si existen; si no, la portada del sitio.
  const empId = config?.empresa_id as string | undefined;
  const { data: cPrueba } = empId ? await admin.from('agenda_citas').select('token_cliente, token_arrendatario, inmueble_id').eq('empresa_id', empId).eq('es_prueba', true).eq('tipo_cita', 'visita_cliente').not('token_cliente', 'is', null).limit(1).maybeSingle() : { data: null };
  const { data: inmP } = cPrueba?.inmueble_id ? await admin.from('agenda_inmuebles').select('numero_inmueble, token_informe_propietario').eq('id', cPrueba.inmueble_id).maybeSingle() : { data: null };
  const { data: prefP } = empId ? await admin.from('agenda_propietario_preferencias').select('token').eq('empresa_id', empId).limit(1).maybeSingle() : { data: null };
  const { data: solP } = empId ? await admin.from('agenda_solicitudes_propietario').select('id').eq('empresa_id', empId).limit(1).maybeSingle() : { data: null };
  const L = {
    // Simulaciones (aplicacion/js/simulador-visita.js e inspeccion.js): la página REAL con una cita ficticia que no toca la base de datos.
    // Así los botones siempre funcionan, sin depender de que exista una cita de prueba vigente.
    visita: `${SITIO}/visita/demo-cliente`,
    arr: `${SITIO}/arrendatario/demo-arrendatario`,
    informe: inmP?.token_informe_propietario ? `${SITIO}/propietario/${inmP.token_informe_propietario}` : SITIO,
    prefs: prefP?.token ? `${SITIO}/preferencias/${prefP.token}` : SITIO,
    responder: solP?.id ? `${SITIO}/responder/${solP.id}` : SITIO,
    insp: `${SITIO}/inspeccion/demo`,
  };
  const T = 'sim+prueba@example.com';
  const dir = 'Calle 12 # 5-30, CENTRO, Chía';
  const wa = (t: string) => ({ texto: t, url: 'https://wa.me/573001112233', variante: 'whatsapp' as const });
  const llamar = (t: string) => ({ texto: t, url: 'tel:+573001112233', variante: 'llamar' as const });
  const base = { modoPruebas: false, destinatarioReal: T };

  const datos = (filas: [string, string][]) => `<table role="presentation" width="100%" style="border-collapse:collapse">${filas.map(([a, b]) => `<tr><td style="padding:10px 0;border-bottom:1px solid #e7ebee;color:#63707a;font-size:13px;width:36%">${a}</td><td style="padding:10px 0;border-bottom:1px solid #e7ebee;font-weight:600;color:${marca.principal}">${b}</td></tr>`).join('')}</table>`;
  const tarjeta = (dia: string, num: number, mes: string, hora: string, extra: string) => `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:2px solid ${marca.principal};border-radius:14px;margin:0 0 18px;overflow:hidden"><tr><td style="background:${marca.principal};color:#ffffff;padding:12px 16px"><div style="font-size:24px;font-weight:700;text-transform:capitalize">${dia} ${num}</div><div style="font-size:15px">de ${mes}</div></td></tr><tr><td style="padding:14px 16px"><div style="font-size:30px;font-weight:700;color:${marca.principal}">${hora}</div>${extra}</td></tr></table>`;
  const motivoOpciones = [['Cambió mi horario o mis planes', 'planes'], ['No alcancé a llegar en esa hora', 'horario'], ['Encontré otro inmueble', 'otro'], ['El precio o las condiciones no me convencieron', 'precio'], ['Prefiero contarlo con mis palabras', 'otra']].map(([t, k]) => enlaceVisita(`${L.visita}?motivo=${k}`, t, marca)).join('');
  const asesorBotones: BotonCorreo[] = [wa('Escribir a Andrés por WhatsApp'), llamar('Llamar a Andrés')];

  const llegada: BotonCorreo[] = [{ texto: 'Cómo llegar (Google Maps)', url: 'https://www.google.com/maps/search/?api=1&query=4.8610,-74.0326', variante: 'mapa' }, { texto: 'Cómo llegar (Waze)', url: 'https://waze.com/ul?ll=4.8610,-74.0326&navigate=yes', variante: 'waze' }];
  const cambiarCancelar = botonCorreo(marca, { texto: 'Cambiar la hora de mi visita', url: L.visita, variante: 'contorno' }) + botonCorreo(marca, { texto: 'Cancelar mi visita', url: L.visita, variante: 'contorno' });
  const prefsBoton: BotonCorreo = { texto: 'Elegir cómo recibir mis avisos', url: L.prefs, variante: 'contorno' };
  const correos = [
    { grupo: 'Cliente', nombre: 'Confirmación de la visita', cuando: 'Al instante de agendar una visita desde la página pública.', para: 'Cliente', asunto: 'Tu visita está confirmada',
      html: correoVisita(marca, { ...base, etiqueta: 'Confirmación de visita · Inmueble 1234', motivo: 'Te escribimos porque acabas de agendar una visita. Este correo sale automáticamente al agendar.', puntualidad: true,
        titulo: 'Tu visita está confirmada', cuerpo: `<p style="margin:0 0 12px">Hola María, te confirmamos tu visita. Aquí están los datos.</p>${datos([['Inmueble', '1234'], ['Fecha', 'martes, 17 de noviembre de 2026'], ['Hora', '3:00 p. m.'], ['Dirección', dir], ['Tu asesor', 'Andrés Gil · 300 111 2233']])}`,
        boton: { texto: 'Confirmo que asistiré', url: `${L.visita}?accion=confirmar` },
        despues: `<p style="margin:0 0 12px">Toca <b>«Confirmo que asistiré»</b> para avisarnos que irás: así tu asesor sabe que cuenta contigo.</p>${botonesCorreo(marca, [...llegada, ...asesorBotones])}<p style="margin:16px 0 4px;font-weight:700">¿Algo cambió? Puedes cambiar la hora o cancelar.</p>${cambiarCancelar}<p style="font-size:12.5px;margin:14px 0 0;color:#63707a">¿Quieres recibir información de inmuebles similares a este? <a href="${L.visita}?accion=similares" style="color:#63707a">Da clic aquí</a>.</p>` }) },
    { grupo: 'Cliente', nombre: 'Recordatorio de la visita', cuando: 'Antes de la visita (hasta 24 h), si el cliente aún no la ha confirmado.', para: 'Cliente', asunto: 'Confirma tu visita · Inmueble 1234',
      html: correoVisita(marca, { ...base, etiqueta: 'Recordatorio de visita · Inmueble 1234', motivo: 'Te escribimos porque tienes una visita próxima que aún no has confirmado. Este recordatorio sale automáticamente.', titulo: 'Te esperamos mañana: confirma tu visita',
        cuerpo: `<p style="margin:0 0 12px">Hola María, te recordamos que tu visita es <b>mañana a las 3:00 p. m.</b> en ${dir}. Con un toque nos avisas que asistirás.</p>`,
        despues: `${botonConfirmarAsistencia(`${L.visita}?accion=confirmar`, marca, 'Confirmo que asistiré')}${botonesCorreo(marca, [...llegada, ...asesorBotones])}<p style="margin:16px 0 4px;font-weight:700">¿Algo cambió? Puedes cambiar la hora o cancelar.</p>${cambiarCancelar}` }) },
    { grupo: 'Cliente', nombre: 'Cancelación (cancela el cliente)', cuando: 'Cuando el cliente cancela desde su enlace.', para: 'Cliente', asunto: 'Visita cancelada',
      html: correoBase(marca, { ...base, tema: 'cambio', etiqueta: 'Cancelación de visita · Aviso a quien iba a visitar · Inmueble 1234', motivo: 'Te escribimos ahora porque se canceló una visita que habías agendado. Este aviso sale automáticamente en el momento del cambio.', titulo: 'Cancelaste tu visita',
        cuerpo: `<p style="${P}">Hola María, recibimos tu cancelación de la visita del martes 17 de noviembre, 3:00 p. m. al inmueble en ${dir}.</p><p style="${P}">Tu visita quedó cancelada; si la habías guardado en el calendario de tu teléfono, se actualizará sola. Sin problema: a veces los planes cambian. Cuando quieras, puedes elegir otro horario.</p><div style="margin:18px 0 0;padding:14px 16px;border-radius:12px;background:#f4f6f8"><p style="margin:0 0 4px;font-weight:700">Un toque y nos ayudas a mejorar</p><p style="margin:0 0 6px;font-size:14px">¿Qué fue lo que más pesó? Solo toca una opción; no tomará más de un segundo.</p>${motivoOpciones}<p style="margin:8px 0 0;font-size:13px">Tu respuesta llega directo a nuestro equipo.</p></div>`,
        botones: [{ texto: 'Agendar otro horario', url: SITIO, variante: 'principal' }] }) },
    { grupo: 'Cliente', nombre: 'Cambio de hora de la visita', cuando: 'Cuando el asesor mueve la visita o el arrendatario propone otra hora.', para: 'Cliente', asunto: 'Tu visita cambió de hora',
      html: correoBase(marca, { ...base, tema: 'cambio', etiqueta: 'Cambio de hora de visita · Aviso a quien iba a visitar · Inmueble 1234', motivo: 'Te escribimos ahora porque se cambió la hora de una visita que habías agendado. Este aviso sale automáticamente en el momento del cambio.', titulo: 'Tu visita cambió de hora',
        cuerpo: `<p style="${P}">Hola María, tu visita cambió de hora: <s>martes 17, 3:00 p. m.</s> → <b>miércoles 18 de noviembre, 10:00 a. m.</b></p><p style="${P}">Si este horario no te sirve, puedes elegir otro desde el botón.</p>`, botones: [{ texto: 'Ver o cambiar mi visita', url: L.visita, variante: 'principal' }, ...llegada, ...asesorBotones] }) },
    { grupo: 'Arrendatario', nombre: 'Aviso de visitas programadas', cuando: 'Al agendarse una visita a un inmueble arrendado (un solo correo con todas las visitas próximas).', para: 'Arrendatario', asunto: 'Visitas programadas en tu vivienda',
      html: correoVisita(marca, { ...base, tema: 'arrendatario', etiqueta: 'Aviso de visita · Inmueble 1234', motivo: 'Te escribimos porque se agendó una visita a tu inmueble. Este aviso sale automáticamente cuando se agenda.', titulo: 'Tienes 2 visitas programadas en tu vivienda',
        cuerpo: `<p style="margin:0 0 12px">Hola Óscar, tienes visitas próximas a tu vivienda. Para cada una, toca <b>«Confirmo que estaré»</b> y así sabemos que podemos contar contigo.</p><p style="margin:0 0 12px"><b>Inmueble 1234</b><br>${dir}</p>`, boton: { texto: 'Ver y organizar mis visitas', url: L.arr },
        despues: tarjeta('martes', 17, 'noviembre de 2026', '3:00 p. m.', botonConfirmarAsistencia(`${L.arr}?accion=confirmar`, marca)) + tarjeta('viernes', 20, 'noviembre de 2026', '3:00 p. m.', botonConfirmarAsistencia(`${L.arr}?accion=confirmar`, marca)) + botonesCorreo(marca, asesorBotones) }) },
    { grupo: 'Arrendatario', nombre: 'Cancelación de la visita', cuando: 'Cuando se cancela una visita a su inmueble.', para: 'Arrendatario', asunto: 'Se canceló la visita a tu vivienda',
      html: correoBase(marca, { ...base, tema: 'cambio', etiqueta: 'Cancelación de visita · Aviso a quien vive en el inmueble · Inmueble 1234', motivo: 'Te escribimos ahora porque se canceló una visita a este inmueble. Este aviso sale automáticamente en el momento del cambio.', titulo: 'Se canceló la visita a tu vivienda',
        cuerpo: `<p style="${P}">Hola Óscar, la visita del martes 17 de noviembre, 3:00 p. m. fue cancelada.</p><p style="${P}"><b>¿Qué pasó?</b> La persona interesada canceló su visita desde su enlace.</p><p style="${P}"><b>¿Tienes que hacer algo?</b> No tienes que hacer nada: esa hora queda libre para ti. Sabemos que reorganizar tu día por una visita que no se dio no es agradable, y de verdad agradecemos tu paciencia. Si se agenda otra visita, te avisaremos.</p><p style="${P}">Si algo te incomoda de cómo se están manejando las visitas, escríbenos y lo resolvemos.</p>`, botones: asesorBotones }) },
    { grupo: 'Arrendatario', nombre: 'Inspección programada', cuando: 'Al programar una inspección sobre un inmueble (sale solo al crear la cita).', para: 'Arrendatario', asunto: 'Inspección programada · Inmueble 1234',
      html: correoVisita(marca, { ...base, tema: 'arrendatario', etiqueta: 'Inspección programada · Inmueble 1234', motivo: 'Te escribimos porque se programó una inspección en tu inmueble. Este aviso sale automáticamente al programarla.', titulo: 'Tienes una inspección programada',
        cuerpo: `<p style="margin:0 0 12px">Hola Óscar, vamos a hacer una inspección en tu inmueble. Aquí están los datos.</p><p style="margin:0 0 12px"><b>jueves, 19 de noviembre, 9:00 a. m.</b><br>${dir}<br>Asesor que asistirá: <b>Laura Rojas</b></p><div style="margin:0 0 12px;padding:14px 16px;border-left:4px solid ${marca.accion};background:#f4f6f8;border-radius:4px"><p style="margin:0 0 6px;font-weight:700">Para tu tranquilidad: cómo reconocer a quien llega</p><p style="margin:0 0 8px;font-size:14px">Quien llegue se identificará contigo diciéndote este código, que solo tú y nosotros conocemos:</p><div style="margin:0 0 8px;padding:12px;border-radius:12px;background:#ffffff;text-align:center;font-size:36px;font-weight:700;letter-spacing:12px;padding-left:24px;color:${marca.principal}">4827</div><p style="margin:0;font-size:14px">Si el código coincide, sabes que es quien debe ser. Si no lo dice o no coincide, escríbenos o llámanos antes de abrir.</p></div><div style="padding:14px 16px;background:#f4f6f8;border-radius:4px"><p style="margin:0 0 6px;font-weight:700">Qué más te va a llegar ese día</p><p style="margin:0;font-size:14px">No tienes que abrir ningún enlace ni entrar a ningún sistema: todo te llega a este correo. <b>Poco antes de la hora</b> te enviaremos un código de llegada que le dices al asesor cuando esté contigo. <b>Cuando termine la inspección</b>, te llegará un código de salida para que se lo digas al asesor al despedirse, y enseguida te haremos <b>unas preguntas rápidas</b> sobre cómo te fue.</p></div>`,
        despues: botonesCorreo(marca, asesorBotones) }) },
    { grupo: 'Arrendatario', nombre: 'Número de llegada (30 min antes)', cuando: '30 minutos antes de la inspección, junto con el aviso al asesor.', para: 'Arrendatario', asunto: 'Inspección de hoy a las 9:00 a. m. · Inmueble 1234',
      html: correoVisita(marca, { ...base, tema: 'arrendatario', etiqueta: 'Inspección de hoy · Inmueble 1234 · Código de llegada', motivo: 'Te escribimos porque tu inspección empieza en unos minutos. Este aviso sale automáticamente.', titulo: 'Tu número de llegada',
        cuerpo: `<p style="margin:0 0 8px">Hola Óscar. A las <b>9:00 a. m.</b> llega <b>Laura Rojas</b> a tu inmueble. Primero te dirá su código de identificación (el que te enviamos al programar la inspección).</p><p style="margin:0 0 4px">Cuando lo estés viendo en persona y el código coincida, <b>dile este número de llegada</b>:</p><div style="margin:10px 0 14px;padding:16px;border-radius:14px;background:#f4f6f8;text-align:center;font-size:44px;font-weight:700;letter-spacing:14px;padding-left:28px;color:${marca.principal}">6153</div><p style="margin:0;font-size:13px">Con eso queda registrado que el asesor llegó. Al terminar te enviaremos el número de salida.</p>`,
        despues: botonesCorreo(marca, asesorBotones) }) },
    { grupo: 'Arrendatario', nombre: 'Número de salida', cuando: 'Cuando el asesor registra su llegada en la agenda.', para: 'Arrendatario', asunto: 'Inspección de hoy · Inmueble 1234',
      html: correoVisita(marca, { ...base, tema: 'arrendatario', etiqueta: 'Inspección de hoy · Inmueble 1234 · Código de salida', motivo: 'Te escribimos porque el asesor ya registró su llegada. Este aviso sale automáticamente.', titulo: 'Tu número de salida',
        cuerpo: `<p style="margin:0 0 8px">Hola Óscar. Ya registramos la llegada del asesor. Cuando termine la inspección y esté por irse, <b>dile este número de salida</b>:</p><div style="margin:10px 0 14px;padding:16px;border-radius:14px;background:#f4f6f8;text-align:center;font-size:44px;font-weight:700;letter-spacing:14px;padding-left:28px;color:${marca.principal}">9071</div><p style="margin:0;font-size:13px">Con eso queda constancia de que todo salió bien. Después te haremos unas preguntas rápidas, de menos de un minuto.</p>`,
        despues: botonesCorreo(marca, asesorBotones) }) },
    { grupo: 'Arrendatario', nombre: 'Encuesta de salida', cuando: 'Cuando el asesor registra la salida en la agenda.', para: 'Arrendatario', asunto: 'Gracias por recibirnos en tu inmueble Nº 1234. ¿Cómo estuvo?',
      html: correoVisita(marca, { ...base, tema: 'arrendatario', etiqueta: 'Inspección terminada · Inmueble 1234', motivo: 'Te escribimos porque terminó la visita a tu inmueble. Este aviso sale automáticamente.', titulo: 'Cuéntanos cómo te fue',
        cuerpo: `<p style="margin:0 0 10px">Hola Óscar. Gracias por abrirnos la puerta. Cuéntanos en menos de un minuto cómo te fue. <b>Tus respuestas llegan a la coordinación y no se comparten con el propietario ni con terceros.</b></p><p style="margin:0;font-size:13px">Si el asesor no te dio tu código de salida o algo salió mal, escríbenos o llámanos con los botones de abajo.</p>`,
        despues: botonesCorreo(marca, [{ texto: 'Responder (1 minuto)', url: `${L.insp}?encuesta=1`, variante: 'principal' }, ...asesorBotones]) }) },
    { grupo: 'Asesor', nombre: 'Código para la inspección (30 min antes)', cuando: '30 minutos antes de cada inspección, al asesor asignado.', para: 'Asesor', asunto: 'Tu código para la inspección de las 9:00 a. m.',
      html: correoBase(marca, { ...base, tema: 'arrendatario', etiqueta: 'Inspección de hoy · Inmueble 1234 · Aviso al asesor', motivo: 'Te escribimos porque tu inspección empieza en unos 30 minutos. Este aviso sale automáticamente.', titulo: 'Tu código para la inspección de hoy',
        cuerpo: `<p style="margin:0 0 12px">Hola Laura. A las <b>9:00 a. m.</b> tienes una inspección en ${dir}.</p><p style="margin:0 0 6px">Al llegar, antes de entrar, <b>dile este código al arrendatario</b>. Así comprueba que eres quien debe ser:</p><div style="margin:10px 0 14px;padding:16px;border-radius:14px;background:#f4f6f8;text-align:center;font-size:44px;font-weight:700;letter-spacing:14px;padding-left:28px;color:${marca.principal}">4827</div><p style="margin:0 0 6px"><b>Después:</b> el arrendatario recibe por correo un código de llegada. Pídeselo y regístralo en la agenda. Al terminar, haz lo mismo con el código de salida.</p><p style="margin:0;font-size:13px">No compartas este código con nadie más.</p>`, botones: [{ texto: 'Abrir la agenda', url: SITIO, variante: 'principal' }] }) },
    { grupo: 'Propietario', nombre: 'Visita nueva en su inmueble', cuando: 'Cuando se agenda una visita (si el propietario eligió «un correo con cada visita»). El bloque «Te puede interesar» solo sale si aceptó la publicidad.', para: 'Propietario', asunto: 'Nueva visita (arriendo) en tu inmueble Nº 1234',
      html: correoBase(marca, { ...base, tema: 'visitaprop', etiqueta: 'Nueva visita · Gestión de arriendo · Inmueble Nº 1234', motivo: 'Te escribimos porque alguien agendó una visita a tu inmueble. Por ahora te avisamos de cada visita; puedes cambiarlo cuando quieras con el botón de abajo.', titulo: 'Se agendó una visita en tu inmueble',
        cuerpo: `<p style="${P}">Hola Mario, te informamos que un cliente interesado visitará tu inmueble:</p><p style="${P}"><b>Tipo de gestión:</b> Arriendo<br><b>Fecha:</b> martes 17 de noviembre, 3:00 p. m.<br><b>Dirección:</b> ${dir}<br><b>Asesor a cargo:</b> Andrés Gil · 300 111 2233</p><div style="margin:22px 0 4px;padding:18px 18px 8px;background:#f4f4f4;border-radius:18px;text-align:center"><div style="font-weight:600;font-size:17px;color:${marca.principal};margin-bottom:6px">Tú decides cuándo te avisamos</div><div style="font-size:14.5px;line-height:1.6;color:#4d4d4d;margin-bottom:6px">Elige cómo prefieres enterarte de las visitas y de las cancelaciones de tu inmueble: un aviso por cada una, un resumen semanal o un resumen mensual.</div>${botonCorreo(marca, { texto: 'Elegir cómo recibir mis avisos', url: L.prefs, variante: 'principal' })}</div>`,
        botones: [{ texto: 'Ver el informe de mi inmueble', url: L.informe, variante: 'contorno' }, ...asesorBotones],
        despues: bloqueCaptacion(marca, L.prefs) }) },
    { grupo: 'Propietario', nombre: 'Cancelación de una visita', cuando: 'Cuando se cancela una visita a su inmueble (según lo que haya elegido en sus preferencias para las cancelaciones).', para: 'Propietario', asunto: 'Visita cancelada (arriendo) en tu inmueble Nº 1234',
      html: correoBase(marca, { ...base, tema: 'cambio', etiqueta: 'Cancelación de visita · Aviso al propietario · Gestión de arriendo · Inmueble Nº 1234', motivo: 'Te escribimos porque se canceló una visita a tu inmueble. No tienes que hacer nada: tu inmueble sigue publicado y el asesor sigue atento a nuevas visitas. Puedes ajustar cuándo te avisamos con el botón de abajo.', titulo: 'Se canceló una visita en tu inmueble',
        cuerpo: `<p style="${P}">Hola Mario, te avisamos que la visita del martes 17 de noviembre, 3:00 p. m. a tu inmueble Nº 1234 (${dir}) fue cancelada.</p><p style="${P}"><b>¿Qué pasó?</b> La persona interesada canceló su visita desde su enlace.</p><p style="${P}"><b>Tipo de gestión:</b> Arriendo</p><p style="${P}"><b>Estado del inmueble:</b> arrendado y ocupado; las visitas se coordinan con quien vive allí.</p><p style="${P}"><b>¿Tienes que hacer algo?</b> No necesitas hacer nada; seguimos pendientes de nuevas visitas. Si la persona elige otro horario, te avisaremos.</p><p style="${P}"><b>Si tienes dudas, tu asesor es:</b> Andrés Gil · 300 111 2233.</p>`,
        botones: [{ texto: 'Ver el informe de mi inmueble', url: L.informe, variante: 'principal' }, ...asesorBotones, prefsBoton] }) },
    { grupo: 'Propietario', nombre: 'Respuesta del asesor a su solicitud', cuando: 'Cuando un asesor le responde desde el sistema (botón «Responder al propietario»).', para: 'Propietario', asunto: 'Respuesta a tu solicitud',
      html: correoBase(marca, { ...base, tema: 'sala', etiqueta: 'Respuesta a tu solicitud de asesoría · Inmueble Nº 1234', motivo: 'Te escribimos porque hiciste una solicitud desde el informe de tu inmueble. Para responder, solo responde a este correo.', titulo: 'Andrés Gil respondió tu solicitud',
        cuerpo: `<p style="margin:0 0 12px">Hola Mario,</p><p style="margin:0 0 12px">Con gusto te ayudo. ¿Te parece si hablamos mañana en la mañana?</p><p style="margin:0 0 12px">Si prefieres, responde a este correo y seguimos por aquí.</p><p style="margin:16px 0 0;font-weight:700">Andrés Gil</p>` }) },
    { grupo: 'Asesor', nombre: 'Aviso de solicitud del propietario', cuando: 'Cuando el propietario pide asesoría o cambio de precio desde su informe.', para: 'Asesor', asunto: 'Un propietario pidió una asesoría · Inmueble Nº 1234',
      html: correoBase(marca, { ...base, tema: 'sala', titulo: 'Un propietario pidió una asesoría', cuerpo: `<p>El propietario del inmueble Nº 1234 te escribió desde su informe:</p>${datos([['Inmueble', 'Nº 1234'], ['Mensaje del propietario', 'Quiero revisar el canon.'], ['Quién escribió', 'Mario Vélez · mario@example.com']])}`, botones: [{ texto: 'Responder al propietario', url: L.responder, variante: 'principal' }] }) },
  ];
  // Proceso de compra (inmuebles en venta): muestras armadas con el MISMO código que usa portal-negociacion.
  const hist = [{ de: 'comprador', accion: 'propuesta', valor: 430000000 }, { de: 'propietario', accion: 'contrapropuesta', valor: 465000000 }, { de: 'comprador', accion: 'propuesta', valor: 450000000 }];
  const ctxVenta = { marca, numero: '1234', direccion: dir, valorPublicado: 480000000, valor: 450000000, url: SITIO, urlAgenda: SITIO, correoDocumentos: 'info@patrimonios.co', asesor: { nombre: 'Mario Ruiz', celular: '3001112233' }, urlGuia: `${SITIO}/como-comprar`, historial: hist, ...base };
  const venta = (grupo: string, nombre: string, cuando: string, para: string, tipo: TipoCorreoNegociacion, extra: Record<string, unknown> = {}) => {
    const r = correoNegociacion(tipo, { ...ctxVenta, ...extra });
    return { grupo, nombre, cuando, para, asunto: r.asunto, html: r.html };
  };
  const correosVenta = [
    venta('Venta', 'Invitación a proponer un valor', 'Cuando el cliente marca «Quiero avanzar» en un inmueble en venta (reemplaza el correo de estudio de arrendatario).', 'Comprador', 'comprador_inicio', { historial: [], valor: 480000000 }),
    venta('Venta', 'Propuesta recibida', 'Cuando el comprador propone un valor. No incluye datos personales del comprador.', 'Propietario', 'propietario_propuesta', { historial: hist.slice(0, 1), valor: 430000000 }),
    venta('Venta', 'El propietario propuso otro valor', 'Cuando el propietario responde con otro valor. Se repite hasta que haya acuerdo o alguien se retire.', 'Comprador', 'comprador_contrapropuesta', { historial: hist.slice(0, 2), valor: 465000000 }),
    venta('Venta', 'Acordaron el valor', 'Cuando una de las partes acepta el valor de la otra. Lleva al formulario de datos para la promesa y dice qué documentos enviar por correo.', 'Comprador', 'comprador_acuerdo'),
    venta('Venta', 'Acordaron el valor', 'Cuando se acuerda el valor. Avisa que el asesor lo contactará.', 'Propietario', 'propietario_acuerdo'),
    venta('Venta', 'Conversación cerrada sin acuerdo', 'Cuando una de las partes da por terminada la conversación, o pasan 7 días sin respuesta.', 'Comprador / propietario', 'comprador_cierre', { evento: 'El propietario decidió no continuar.' }),
    venta('Venta', 'Novedad en una propuesta', 'Cada movimiento (propuesta, contrapropuesta, acuerdo o cierre). Llega SIEMPRE al asesor de la visita y a sus supervisores.', 'Asesor y supervisor', 'interno_movimiento', { evento: 'El propietario propuso otro valor: $ 465.000.000. El comprador ya recibió el aviso.' }),
    venta('Venta', 'Datos para la promesa recibidos', 'Cuando el comprador completa el formulario. El correo no lleva datos personales: se ven en la agenda.', 'Asesor y supervisor', 'interno_promesa'),
  ];
  correos.push(...correosVenta);
  // Radicación del estudio de arrendatario: MISMO código que usa enviar-radicacion-cliente (_shared/radicacion-correo.ts).
  const dRad = {
    numero_inmueble: 1234, direccion: dir, barrio: '', canon: 2500000, cliente_nombre: 'María Gómez',
    aseguradoras: [{
      aseguradora: 'Libertador', link_natural: 'https://analisisweb.ellibertador.co/estudio-digital/datos-basicos/natural', link_juridica: 'https://analisisweb.ellibertador.co/estudio-digital/datos-basicos/natural',
      codigo_inmobiliaria: '1478', asesor_nombre: 'Andrés Gil', asesor_correo: 'asesor@patrimonios.co', nombre_inmobiliaria: marca.nombre,
      costo_porcentaje: 15, costo_valor: 375000, costo_iva: true, estudio_valor: 120000, estudio_iva: false, descuento_porcentaje: 5, descuento_horas: 24, traslado_texto: '',
      costo_nota: 'Se pagan una sola vez, al firmar y antes de recibir el inmueble.',
      instrucciones: 'Ten a la mano tu cédula.\nAbre el enlace del estudio y llena tus datos.\nInvita a tu codeudor para que llene su propio formulario.\nRecibirás la respuesta el mismo día si la información está completa.\nSi te aprueban, revisa el contrato y fírmalo desde tu celular.',
    }],
  };
  correos.push(
    { grupo: 'Cliente', nombre: 'Siguiente paso: estudio de arrendatario', cuando: 'Cuando el cliente elige «quiero avanzar» en un inmueble de arriendo (o el asesor lo reenvía desde la cita). Desglosa estudio y derechos de contrato, aclara que hoy no paga nada y puede incluir un descuento con fecha límite.', para: 'Cliente', asunto: 'Hoy no pagas nada: inicia tu estudio y asegura el inmueble Nº 1234',
      html: htmlRadicacionCliente(marca, dRad, { modoPruebas: false, real: T, paginaUrl: SITIO + '/radicar/ejemplo', asesorWa: '573001112233', asesorNombreCita: 'Andrés Gil', limite: 'miércoles, 18 de noviembre, 3:00 p. m.' }) },
    { grupo: 'Asesor', nombre: 'Aviso: tu cliente quiere avanzar (radicación)', cuando: 'Al mismo tiempo que se le envía el correo de estudio al cliente. Trae botones para llamarlo, escribirle por WhatsApp o correo.', para: 'Asesor', asunto: 'Radicación enviada a María Gómez · Inmueble 1234',
      html: htmlRadicacionAsesor(marca, dRad, { asesorNombre: 'Andrés Gil', clienteNombre: 'María Gómez', clienteEmail: 'maria@correo.com', clienteTel: '300 123 4567', clienteWa: '573001234567', modoPruebas: false, real: T, limite: 'miércoles, 18 de noviembre, 3:00 p. m.' }) },
  );
  const lead = correoLead({
    config, marca, nombre: 'MARÍA GÓMEZ', whatsapp: '573001112233', modoPruebas: false, destinatarioReal: T,
    inmueble: { numero: 1234, ciudad: 'Chía', barrio: 'Centro', tipo_inmueble: 'apartamento', tipo_oferta: 'arriendo', habitaciones: 3, banos: 2, parqueaderos: 1, valor_canon: 2400000 },
  });
  correos.push({ grupo: 'Cliente', nombre: 'Lead de portal: agenda tu visita', cuando: 'Cuando alguien pide información por Ciencuadras, Metrocuadrado o Fincaraíz (llega por la hoja «Contactos» y la función registrar-lead). Solo sale si el inmueble se identificó con seguridad.', para: 'Cliente', asunto: lead.asunto, html: lead.html });
  const alt = correoAlternativas({
    config, marca, nombre: 'MARÍA GÓMEZ', whatsapp: '573001112233', numeroPedido: 1234, tokenBusqueda: '00000000-0000-0000-0000-000000000000', modoPruebas: false, destinatarioReal: T,
    opciones: [
      { numero: 1240, ciudad: 'Chía', barrio: 'Centro', tipo_inmueble: 'apartamento', tipo_oferta: 'arriendo', habitaciones: 3, banos: 2, parqueaderos: 1, valor_canon: 2350000 },
      { numero: 1302, ciudad: 'Chía', barrio: 'La Balsa', tipo_inmueble: 'apartamento', tipo_oferta: 'arriendo', habitaciones: 3, banos: 2, parqueaderos: 2, valor_canon: 2600000 },
    ],
  });
  correos.push({ grupo: 'Cliente', nombre: 'Lead de portal: ya no está disponible, con opciones', cuando: 'Cuando desde «Leads» se pulsa «Ya no está disponible» y se eligen hasta 4 inmuebles parecidos.', para: 'Cliente', asunto: alt.asunto, html: alt.html });
  const nuevos = correoNuevos({
    config, marca, nombre: 'MARÍA GÓMEZ', tokenAviso: '00000000-0000-0000-0000-000000000000', resumen: 'apartamento · en arriendo · Chía · hasta $2.500.000', modoPruebas: false, destinatarioReal: T,
    opciones: [{ numero: 1240, ciudad: 'Chía', barrio: 'Centro', tipo_inmueble: 'apartamento', tipo_oferta: 'arriendo', habitaciones: 3, banos: 2, parqueaderos: 1, valor_canon: 2350000 }],
  });
  correos.push({ grupo: 'Cliente', nombre: 'Búsqueda guardada: llegó algo que coincide', cuando: 'Quien llenó «Cuéntanos qué buscas» y autorizó. Máximo un correo al día, solo con inmuebles que no se le han enviado.', para: 'Cliente', asunto: nuevos.asunto, html: nuevos.html });
  return json({ ok: true, empresas: lista, empresa_usada: config?.empresa_id || null, correos });
});
