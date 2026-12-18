import { buzonPruebas } from '../_shared/destino-cita.ts';
// Edge Function: enviar-correo-cita
// Envía el correo de confirmación de una cita de cliente (visita_cliente).
// Se puede llamar sin sesión (la usa tanto la página pública de reserva como
// la agenda interna), pero solo actúa sobre la cita que se le pasa por id y
// nunca deja mandar a un destinatario distinto al que ya está guardado en esa
// cita — así una llamada externa no puede usarse para mandar correo arbitrario.
//
// Desde el 29-sep-2026 el correo también trae adjunta una invitación de
// calendario (.ics, METHOD:REQUEST) con recordatorios a 24h, 2h y 1h antes,
// para que la visita le quede guardada al cliente en su iPhone/Android igual
// que si la hubiera reservado desde Google Calendar. El UID de esa invitación
// es siempre `cita-<id>@patrimonios.co`, calculado a partir del id de la
// cita — así la función de cancelación (marcar-inmueble-no-disponible) puede
// mandar un METHOD:CANCEL con el mismo UID sin tener que guardar nada extra.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { marcaCorreo } from '../_shared/marca-correo.ts';
import { correoVisita, TEXTO_PUNTUALIDAD } from '../_shared/visita-correo.ts';
import { botonesCorreo, type BotonCorreo } from '../_shared/plantilla-correo.ts';
import { crearTransporte } from '../_shared/transporte-correo.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;


const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(cuerpo: unknown, status = 200) {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function escaparHtml(valor: string | null | undefined): string {
  if (!valor) return '';
  return String(valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatearFecha(fecha: string) {
  try {
    const [a, m, d] = fecha.split('-').map(Number);
    const dt = new Date(a, m - 1, d);
    return dt.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return fecha;
  }
}

function formatearHora(hora: string) {
  const [h, m] = hora.split(':').map(Number);
  const ampm = h >= 12 ? 'p. m.' : 'a. m.';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

// Quita torre/apto/oficina/etc. de la dirección antes de mostrarla al cliente
// — solo debe ver la dirección "de calle", nunca el detalle interno de la unidad.
const REGEX_UNIDAD_INTERNA =
  /\b(AP|APTO|APT|APARTAMENTO|CS|CASA|IN|INT|INTERIOR|PISO|T|TORRE|TO|BLOQUE|BQ|BL|OF|OFC|OFICINA|MZ|MANZANA|CONJ|CON|DP|CONS|CONSULTORIO|LC|LOCAL(ES)?|L)\s*\d+\b/gi;

function limpiarDireccion(direccion: string | null | undefined): string {
  if (!direccion) return '';
  return direccion
    .replace(REGEX_UNIDAD_INTERNA, ' ')
    .replace(/[,-]{2,}/g, ',').replace(/\s+,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,-]+|[\s,-]+$/g, '')
    .trim();
}


function filaDato(icono: string, etiqueta: string, valor: string): string {
  return `
      <tr>
        <td style="padding:12px 0;vertical-align:middle;border-bottom:1px solid #efefef">
          <div style="font-size:13px;color:#6b6b6b;margin-bottom:2px">${etiqueta}</div>
          <div style="font-size:17px;font-weight:600;line-height:1.4">${valor}</div>
        </td>
      </tr>`;
}

// ---------------------------------------------------------------------------
// Invitación de calendario (.ics). Colombia no tiene horario de verano (UTC-5
// todo el año), así que convertir a UTC es simplemente sumar 5 horas — no hace
// falta un bloque VTIMEZONE completo.
// ---------------------------------------------------------------------------
function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function aFechaICSUTC(fecha: string, hora: string): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const [hh, mm, ss] = hora.split(':').map(Number);
  const dt = new Date(Date.UTC(anio, mes - 1, dia, (hh || 0) + 5, mm || 0, ss || 0));
  return `${dt.getUTCFullYear()}${pad2(dt.getUTCMonth() + 1)}${pad2(dt.getUTCDate())}T${pad2(dt.getUTCHours())}${pad2(dt.getUTCMinutes())}${pad2(dt.getUTCSeconds())}Z`;
}

function marcaDeTiempoICSAhora(): string {
  const ahora = new Date();
  return `${ahora.getUTCFullYear()}${pad2(ahora.getUTCMonth() + 1)}${pad2(ahora.getUTCDate())}T${pad2(ahora.getUTCHours())}${pad2(ahora.getUTCMinutes())}${pad2(ahora.getUTCSeconds())}Z`;
}

function escaparICS(texto: string | null | undefined): string {
  return String(texto || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

// RFC 5545: una línea de contenido no debe superar 75 octetos; se "pliega"
// con un salto de línea seguido de un espacio.
function plegarLineaICS(linea: string): string {
  const partes: string[] = [];
  let resto = linea;
  while (resto.length > 74) {
    partes.push(resto.slice(0, 74));
    resto = ' ' + resto.slice(74);
  }
  partes.push(resto);
  return partes.join('\r\n');
}

function uidCalendarioCita(citaId: string): string {
  return `cita-${citaId}@patrimonios.co`;
}

function construirICS(opts: {
  metodo: 'REQUEST' | 'CANCEL';
  uid: string;
  secuencia: number;
  dtStart: string;
  dtEnd: string;
  resumen: string;
  descripcion: string;
  ubicacion?: string;
  organizadorNombre: string;
  organizadorEmail: string;
  asistenteNombre: string;
  asistenteEmail: string;
  conAlarmas: boolean;
}): string {
  const lineas: (string | null)[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Patrimonios Inmobiliarios//Agenda de Citas//ES',
    `METHOD:${opts.metodo}`,
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${opts.uid}`,
    `DTSTAMP:${marcaDeTiempoICSAhora()}`,
    `SEQUENCE:${opts.secuencia}`,
    `DTSTART:${opts.dtStart}`,
    `DTEND:${opts.dtEnd}`,
    plegarLineaICS(`SUMMARY:${escaparICS(opts.resumen)}`),
    plegarLineaICS(`DESCRIPTION:${escaparICS(opts.descripcion)}`),
    opts.ubicacion ? plegarLineaICS(`LOCATION:${escaparICS(opts.ubicacion)}`) : null,
    plegarLineaICS(`ORGANIZER;CN=${escaparICS(opts.organizadorNombre)}:mailto:${opts.organizadorEmail}`),
    plegarLineaICS(
      `ATTENDEE;CN=${escaparICS(opts.asistenteNombre)};ROLE=REQ-PARTICIPANT;RSVP=${opts.metodo === 'REQUEST' ? 'TRUE' : 'FALSE'}:mailto:${opts.asistenteEmail}`,
    ),
    `STATUS:${opts.metodo === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
    'TRANSP:OPAQUE',
  ];
  if (opts.conAlarmas) {
    const recordatorios: [string, string][] = [
      ['-P1D', '24 horas'],
      ['-PT2H', '2 horas'],
      ['-PT1H', '1 hora'],
    ];
    for (const [trigger, etiqueta] of recordatorios) {
      lineas.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        plegarLineaICS(`DESCRIPTION:Recordatorio: tu visita es en ${etiqueta}`),
        `TRIGGER:${trigger}`,
        'END:VALARM',
      );
    }
  }
  lineas.push('END:VEVENT', 'END:VCALENDAR');
  return lineas.filter((l): l is string => l !== null).join('\r\n');
}

async function registrarLog(
  admin: ReturnType<typeof createClient>,
  fila: {
    empresa_id: string;
    cita_id: string | null;
    destinatario_tipo: string;
    destinatario_email: string | null;
    asunto: string | null;
    estado: 'enviado' | 'fallido' | 'omitido';
    detalle_error?: string | null;
    modo_pruebas: boolean;
  },
) {
  try {
    await admin.from('agenda_correos_log').insert(fila);
  } catch {
    // Si ni el registro del intento se puede guardar, no hay nada más que hacer aquí.
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: 'Cuerpo de la solicitud inválido.' }, 400);
  }

  const citaId = String(body.cita_id || '');
  if (!citaId) return json({ ok: false, error: 'Falta cita_id.' }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: cita, error: errorCita } = await admin
    .from('agenda_citas')
    .select(
      'id, empresa_id, inmueble_id, asesor_id, fecha, hora_inicio, hora_fin, cliente_nombre, cliente_email, cliente_telefono, tipo_cita, direccion_libre, ciudad_libre, token_cliente, estado, es_prueba',
    )
    .eq('id', citaId)
    .maybeSingle();

  if (errorCita || !cita) {
    return json({ ok: false, error: 'No se encontró esa cita.' }, 404);
  }

  if (cita.tipo_cita !== 'visita_cliente') {
    // Las citas internas (captación, inventario, etc.) todavía no tienen un
    // correo de cliente que enviar — no es un error, simplemente no aplica.
    return json({ ok: true, enviado: false, motivo: 'Este tipo de cita no envía correo de cliente.' });
  }

  const { data: config } = await admin
    .from('agenda_configuracion')
    .select(
      'correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_smtp_password_secret_id, correo_modo_pruebas, correo_pruebas_destino, imagen_correo_url, logo_url, color_principal, color_accion, contacto_empresa, correo_contacto, telefono, nombre_comercial, dominio_publico, empresa:agenda_empresas(slug)',
    )
    .eq('empresa_id', cita.empresa_id)
    .maybeSingle();
  if (cita.estado === 'cancelada') {
    return json({ ok: true, enviado: false, motivo: 'La cita está cancelada: no se envía confirmación.' });
  }
  if (cita.es_prueba && config?.correo_modo_pruebas === false) {
    return json({ ok: true, enviado: false, motivo: 'Cita de prueba: no se escribe a correos reales.' });
  }
  const marca = marcaCorreo(config);

  const modoPruebas = config?.correo_modo_pruebas !== false;
  const buzon = buzonPruebas(config?.correo_pruebas_destino);
  if (modoPruebas && !buzon) return json({ ok: false, error: 'Configura un único correo de pruebas válido. No se envió el aviso.' }, 409);

  if (!config?.correo_smtp_host || !config?.correo_smtp_password_secret_id) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'cliente',
      destinatario_email: cita.cliente_email || null,
      asunto: null,
      estado: 'omitido',
      detalle_error: 'Todavía no se ha guardado la configuración de correo (host o contraseña faltante).',
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviado: false, motivo: 'Correo no configurado todavía.' });
  }

  if (!cita.cliente_email) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'cliente',
      destinatario_email: null,
      asunto: null,
      estado: 'omitido',
      detalle_error: 'La cita no tiene un correo de cliente guardado.',
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviado: false, motivo: 'La cita no tiene correo de cliente.' });
  }

  let asesorNombre = '';
  let asesorCelular = '';
  if (cita.asesor_id) {
    const { data: asesor } = await admin
      .from('agenda_asesores')
      .select('nombre, celular')
      .eq('id', cita.asesor_id)
      .maybeSingle();
    asesorNombre = asesor?.nombre || '';
    asesorCelular = asesor?.celular || '';
  }

  let direccion = cita.direccion_libre || '';
  let ciudad = cita.ciudad_libre || '';
  let latitud: number | string | null = null;
  let longitud: number | string | null = null;
  let numeroInmueble: number | null = null;
  let inmuebleOcupado = false;
  if (cita.inmueble_id) {
    const { data: inmueble } = await admin
      .from('agenda_inmuebles')
      .select('numero_inmueble, direccion, ciudad, barrio, latitud, longitud, estado_crm, sin_aviso_arrendatario')
      .eq('id', cita.inmueble_id)
      .maybeSingle();
    if (inmueble) {
      direccion = inmueble.direccion || direccion;
      ciudad = [inmueble.barrio, inmueble.ciudad].filter(Boolean).join(', ') || ciudad;
      latitud = inmueble.latitud;
      longitud = inmueble.longitud;
      numeroInmueble = inmueble.numero_inmueble;
      // Con «sin aviso al arrendatario» el inmueble se trata como uno libre: ni nota para el cliente ni aviso al arrendatario.
      inmuebleOcupado = String(inmueble.estado_crm || '').trim().toLowerCase() === 'rentando' && inmueble.sin_aviso_arrendatario !== true;
    }
  }
  direccion = limpiarDireccion(direccion);

  const destinatarioReal = cita.cliente_email;
  const destinatarioEnvio = modoPruebas ? buzon : destinatarioReal;

  const fechaTexto = formatearFecha(cita.fecha);
  const horaTexto = formatearHora(cita.hora_inicio.slice(0, 5));
  const direccionCompleta = [direccion, ciudad].filter(Boolean).join(', ');

  // Si la visita se movió de hora (el cliente la reagendó o aceptó otra hora), el correo lo dice claro.
  const reagendada = body.reagendada === true;
  const asunto = reagendada
    ? `Tu visita cambió de hora — ${fechaTexto} a las ${horaTexto}`
    : `Confirmación de tu visita — ${fechaTexto} a las ${horaTexto}`;

  // Botones de acción: solo se muestran los que sí tienen a dónde apuntar.
  const tieneCoordenadas = latitud !== null && latitud !== undefined && longitud !== null && longitud !== undefined;
  const wazeUrl = tieneCoordenadas
    ? `https://waze.com/ul?ll=${latitud},${longitud}&navigate=yes`
    : direccionCompleta
      ? `https://waze.com/ul?q=${encodeURIComponent(`${direccionCompleta}, Colombia`)}&navigate=yes`
      : null;
  const mapsUrl = tieneCoordenadas
    ? `https://www.google.com/maps/search/?api=1&query=${latitud},${longitud}`
    : direccionCompleta
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${direccionCompleta}, Colombia`)}`
      : null;
  const celularLimpio = asesorCelular ? asesorCelular.replace(/[^0-9]/g, '') : '';
  const mensajeWhatsapp = `Hola${asesorNombre ? ' ' + asesorNombre : ''}, te escribo por mi visita del ${fechaTexto} a las ${horaTexto}.`;
  const whatsappUrl = celularLimpio ? `https://wa.me/${celularLimpio}?text=${encodeURIComponent(mensajeWhatsapp)}` : null;
  const llamarUrl = asesorCelular ? `tel:${asesorCelular.replace(/\s+/g, '')}` : null;

  const enlaces = botonesCorreo(marca, ([
    { texto: 'Cómo llegar (Google Maps)', url: mapsUrl, variante: 'mapa' },
    { texto: 'Cómo llegar (Waze)', url: wazeUrl, variante: 'waze' },
    { texto: 'Escribir por WhatsApp al asesor', url: whatsappUrl, variante: 'whatsapp' },
    { texto: 'Llamar al asesor', url: llamarUrl, variante: 'llamar' },
  ] as { texto: string; url: string | null; variante: 'mapa' | 'waze' | 'whatsapp' | 'llamar' }[]).filter((b) => !!b.url) as BotonCorreo[]);
  let filasDatos = numeroInmueble ? filaDato('', 'Inmueble', escaparHtml(String(numeroInmueble))) : '';
  filasDatos += filaDato('', 'Fecha', escaparHtml(fechaTexto));
  filasDatos += filaDato('', 'Hora', escaparHtml(horaTexto));
  if (direccion) {
    filasDatos += filaDato('', 'Dirección', `${escaparHtml(direccion)}${ciudad ? `, ${escaparHtml(ciudad)}` : ''}`);
  }
  if (asesorNombre) {
    filasDatos += filaDato(
      '',
      'Tu asesor',
      `${escaparHtml(asesorNombre)}${asesorCelular ? ` · ${escaparHtml(asesorCelular)}` : ''}`,
    );
  }

  const html = correoVisita(marca, {
    titulo: reagendada ? 'Tu nuevo horario está confirmado' : 'Tu visita está confirmada',
    preheader: `${numeroInmueble ? `Inmueble ${numeroInmueble}: ` : ''}${fechaTexto}, ${horaTexto}. Consulta o cambia tu visita.`,
    modoPruebas, destinatarioReal, puntualidad: true,
    cuerpo: `<p style="margin:0 0 12px">${cita.cliente_nombre ? `Hola ${escaparHtml(cita.cliente_nombre)}. ` : ''}${reagendada ? 'Este horario reemplaza al anterior.' : 'Estos son los datos de tu visita.'}</p><table role="presentation" width="100%" style="border-collapse:collapse">${filasDatos}</table>`,
    etiqueta: `Confirmación de visita${numeroInmueble ? ` · Inmueble ${numeroInmueble}` : ''}`,
    motivo: 'Te escribimos porque acabas de agendar una visita. Este correo sale automáticamente al agendar.',
    boton: cita.token_cliente ? { texto: 'Confirmo que asistiré', url: `https://citas.patrimonios.co/visita/${cita.token_cliente}?accion=confirmar` } : undefined,
    despues: `${cita.token_cliente ? '<p style="margin:0 0 12px">Toca <b>«Confirmo que asistiré»</b> para avisarnos que irás: así tu asesor sabe que cuenta contigo.</p>' : ''}${inmuebleOcupado ? '<p style="margin:0 0 12px"><b>Inmueble ocupado:</b> tu visita sigue confirmada. Si recibes un aviso para elegir otra hora, no vayas a la hora anterior. Revisa tu correo antes de salir.</p>' : ''}${enlaces}${cita.token_cliente ? `<p style="font-size:14px;margin:12px 0 0">¿Necesitas cambiarla o cancelarla? <a href="https://citas.patrimonios.co/visita/${cita.token_cliente}">Ver, cambiar o cancelar mi visita</a>.</p>` : ''}<p style="font-size:13px;margin:12px 0 0">Puedes añadir el archivo adjunto a tu calendario.</p>${cita.token_cliente && !reagendada ? `<p style="font-size:12.5px;margin:14px 0 0;color:#63707a">¿Quieres recibir información de inmuebles similares a este? <a href="https://citas.patrimonios.co/visita/${cita.token_cliente}?accion=similares" style="color:#63707a">Da clic aquí</a>.</p>` : ''}`,
  });

  let password: string | null = null;
  try {
    const { data: pw, error: errorPw } = await admin.rpc('agenda_obtener_password_correo', {
      p_empresa_id: cita.empresa_id,
    });
    if (errorPw) throw errorPw;
    password = pw as string;
  } catch (e) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'cliente',
      destinatario_email: destinatarioEnvio,
      asunto,
      estado: 'fallido',
      detalle_error: 'No se pudo leer la contraseña guardada: ' + (e instanceof Error ? e.message : String(e)),
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviado: false, motivo: 'No se pudo leer la contraseña SMTP.' });
  }

  if (!password) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'cliente',
      destinatario_email: destinatarioEnvio,
      asunto,
      estado: 'omitido',
      detalle_error: 'No hay contraseña SMTP guardada todavía.',
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviado: false, motivo: 'Falta guardar la contraseña SMTP.' });
  }

  // Invitación de calendario (.ics) — se adjunta siempre que la cita tenga
  // hora de inicio y de fin, con el mismo esquema de UID que usará después
  // la cancelación si el inmueble deja de estar disponible.
  const nombreRemitente = config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas';
  const descripcionICS = [
    numeroInmueble ? `Inmueble Nº ${numeroInmueble}` : null,
    direccionCompleta || null,
    asesorNombre ? `Asesor: ${asesorNombre}${asesorCelular ? ' · ' + asesorCelular : ''}` : null,
    TEXTO_PUNTUALIDAD.calendario,
  ]
    .filter(Boolean)
    .join('\n');
  const icsContent = construirICS({
    metodo: 'REQUEST',
    uid: uidCalendarioCita(cita.id),
    // Con el mismo UID, el calendario solo actualiza el evento si SEQUENCE sube: al reagendar usamos la hora actual.
    secuencia: reagendada ? Math.floor(Date.now() / 1000) : 0,
    dtStart: aFechaICSUTC(cita.fecha, cita.hora_inicio),
    dtEnd: aFechaICSUTC(cita.fecha, cita.hora_fin || cita.hora_inicio),
    resumen: `Visita inmueble${numeroInmueble ? ' Nº ' + numeroInmueble : ''}${direccion ? ' — ' + direccion : ''}`,
    descripcion: descripcionICS,
    ubicacion: direccionCompleta || undefined,
    organizadorNombre: nombreRemitente,
    organizadorEmail: config.correo_remitente_email,
    asistenteNombre: cita.cliente_nombre || destinatarioEnvio,
    asistenteEmail: destinatarioEnvio,
    conAlarmas: true,
  });

  try {
    const transporte = crearTransporte({
      host: config.correo_smtp_host,
      port: config.correo_smtp_puerto || 587,
      secure: config.correo_smtp_seguridad === 'ssl',
      auth: {
        user: config.correo_smtp_usuario || config.correo_remitente_email,
        pass: password,
      },
    });

    await transporte.sendMail({
      from: `${nombreRemitente} <${config.correo_remitente_email}>`,
      to: destinatarioEnvio,
      subject: asunto,
      html,
      icalEvent: {
        method: 'REQUEST',
        filename: 'visita.ics',
        content: icsContent,
      },
    });

    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'cliente',
      destinatario_email: destinatarioEnvio,
      asunto,
      estado: 'enviado',
      modo_pruebas: modoPruebas,
    });

    // Inmueble Rentando: el arrendatario se entera solo (no depende de que el asesor se acuerde del botón).
    // El portal de acuerdo de horario manda sin_aviso_arrendatario porque él mismo ya notifica a las partes.
    if (inmuebleOcupado && body.sin_aviso_arrendatario !== true) {
      try {
        const respuesta = await fetch(`${SUPABASE_URL}/functions/v1/avisar-arrendatario`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SERVICE_ROLE_KEY}`, apikey: SERVICE_ROLE_KEY },
          body: JSON.stringify({ cita_id: cita.id }),
          signal: AbortSignal.timeout(15000),
        });
        if (!respuesta.ok) console.error('enviar-correo-cita: el aviso al arrendatario respondió', respuesta.status);
      } catch (e) {
        // El correo al cliente ya salió; el aviso al arrendatario también se puede mandar a mano desde la agenda.
        console.error('enviar-correo-cita: no se pudo avisar al arrendatario', e instanceof Error ? e.message : e);
      }
    }

    return json({ ok: true, enviado: true });
  } catch (e) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'cliente',
      destinatario_email: destinatarioEnvio,
      asunto,
      estado: 'fallido',
      detalle_error: e instanceof Error ? e.message : String(e),
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviado: false, motivo: 'Falló el envío SMTP.' });
  }
});
