import { buzonPruebas } from '../_shared/destino-cita.ts';
// Edge Function: enviar-correo-propietario
// Avisa a todos los propietarios (con correo registrado) de un inmueble que
// se agendó una cita de cliente sobre su inmueble. Igual que
// enviar-correo-cita: se puede llamar sin sesión, pero solo actúa sobre la
// cita que se le pasa por id y solo lee/envía a los correos que ya están
// guardados en agenda_propietarios para ese inmueble — nunca a un
// destinatario arbitrario que venga en la solicitud.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { enlaceInmueble, marcaCorreo, bloqueCaptacion, pieLegal } from '../_shared/marca-correo.ts';
import { correoBase, filaCorreo, botonCorreo } from '../_shared/plantilla-correo.ts';
import { crearTransporte } from '../_shared/transporte-correo.ts';
import { preferenciasDe, urlPreferencias } from '../_shared/preferencias-propietario.ts';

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

// Misma limpieza de dirección que enviar-correo-cita: quita torre/apto/oficina/etc.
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

// ---------------------------------------------------------------------------
// Invitación de calendario (.ics) para el propietario — mismo mecanismo que
// enviar-correo-cita (Colombia no tiene horario de verano, así que convertir
// a UTC es simplemente sumar 5 horas). Se usa el MISMO UID que la invitación
// del cliente (uidCalendarioCita) porque es el mismo evento, solo que con un
// ATTENDEE distinto: así, si en el futuro se cancela, basta reenviar un
// METHOD:CANCEL con ese UID a cada destinatario para que lo quite de su
// calendario. Por ahora, marcar-inmueble-no-disponible solo le avisa al
// cliente de la cancelación; el calendario del propietario queda pendiente
// como mejora aparte.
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
        plegarLineaICS(`DESCRIPTION:Recordatorio: visita agendada en tu inmueble en ${etiqueta}`),
        `TRIGGER:${trigger}`,
        'END:VALARM',
      );
    }
  }
  lineas.push('END:VEVENT', 'END:VCALENDAR');
  return lineas.filter((l): l is string => l !== null).join('\r\n');
}

function filaBoton(url: string, colorFondo: string, colorTexto: string, icono: string, texto: string): string {
  return `
      <tr><td style="padding:7px 0">
        <table role="presentation" width="100%" align="center" cellpadding="0" cellspacing="0" border="0" style="max-width:380px;margin:0 auto"><tr>
          <td align="center" bgcolor="${colorFondo}" style="border-radius:999px;border:1px solid ${colorFondo === '#ffffff' ? colorTexto : colorFondo}">
            <a href="${url}" target="_blank" style="display:block;padding:15px 18px;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:15px;font-weight:600;color:${colorTexto};text-decoration:none;border-radius:999px">
              ${icono ? icono + '&nbsp;&nbsp;' : ''}${texto}
            </a>
          </td>
        </tr></table>
      </td></tr>`;
}

function filaDato(icono: string, etiqueta: string, valor: string): string {
  return `
      <tr>
        <td style="padding:12px 14px 12px 0;vertical-align:middle;width:44px;border-bottom:1px solid #efefef"><div style="width:40px;height:40px;line-height:40px;text-align:center;border-radius:50%;background:#e3f8f7;font-size:19px">${icono}</div></td>
        <td style="padding:12px 0;vertical-align:middle;border-bottom:1px solid #efefef">
          <div style="font-size:13px;color:#6b6b6b;margin-bottom:2px">${etiqueta}</div>
          <div style="font-size:16px;color:#1a2c45;font-weight:600;line-height:1.4">${valor}</div>
        </td>
      </tr>`;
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

// Un mismo propietario puede tener varios correos separados por ';' en la
// hoja de origen. Aquí los separamos y validamos, uno por uno.
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function extraerCorreosValidos(campoEmail: string | null | undefined): string[] {
  if (!campoEmail) return [];
  return campoEmail
    .split(/[;,\s]+/)
    .map((c) => c.trim().toLowerCase())
    .filter((c) => REGEX_EMAIL.test(c));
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
    .select('id, empresa_id, inmueble_id, asesor_id, fecha, hora_inicio, hora_fin, tipo_cita, estado, es_prueba')
    .eq('id', citaId)
    .maybeSingle();

  if (errorCita || !cita) {
    return json({ ok: false, error: 'No se encontró esa cita.' }, 404);
  }

  if (cita.tipo_cita !== 'visita_cliente') {
    // Solo avisamos al propietario cuando es una visita real de un cliente
    // interesado sobre su inmueble; las citas internas no aplican.
    return json({ ok: true, enviados: 0, motivo: 'Este tipo de cita no envía correo de propietario.' });
  }

  if (!cita.inmueble_id) {
    return json({ ok: true, enviados: 0, motivo: 'La cita no tiene un inmueble asociado.' });
  }

  const { data: config } = await admin
    .from('agenda_configuracion')
    .select(
      'correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_smtp_password_secret_id, correo_modo_pruebas, correo_pruebas_destino, imagen_correo_url, logo_url, color_principal, color_accion, plantilla_enlace_inmueble, dominio_publico, contacto_empresa, correo_contacto, telefono, nombre_comercial, empresa:agenda_empresas(slug)',
    )
    .eq('empresa_id', cita.empresa_id)
    .maybeSingle();
  const marca = marcaCorreo(config);

  const modoPruebas = config?.correo_modo_pruebas !== false;
  const buzon = buzonPruebas(config?.correo_pruebas_destino);
  if (modoPruebas && !buzon) return json({ ok: false, error: 'Configura un único correo de pruebas válido. No se envió el aviso.' }, 409);
  if (cita.estado === 'cancelada') return json({ ok: true, enviados: 0, motivo: 'La cita está cancelada.' });
  if (cita.es_prueba && !modoPruebas) return json({ ok: true, enviados: 0, motivo: 'Cita de prueba: no se escribe a correos reales.' });

  if (!config?.correo_smtp_host || !config?.correo_smtp_password_secret_id) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'propietario',
      destinatario_email: null,
      asunto: null,
      estado: 'omitido',
      detalle_error: 'Todavía no se ha guardado la configuración de correo (host o contraseña faltante).',
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviados: 0, motivo: 'Correo no configurado todavía.' });
  }

  const { data: inmueble } = await admin
    .from('agenda_inmuebles')
    .select('numero_inmueble, direccion, ciudad, barrio, latitud, longitud, token_informe_propietario, tipo_oferta')
    .eq('id', cita.inmueble_id)
    .maybeSingle();

  if (!inmueble) {
    return json({ ok: true, enviados: 0, motivo: 'No se encontró el inmueble de la cita.' });
  }

  const { data: propietarios } = await admin
    .from('agenda_propietarios')
    .select('nombre, email')
    .eq('empresa_id', cita.empresa_id)
    .eq('numero_inmueble', inmueble.numero_inmueble);

  // Un mismo correo puede repetirse entre varios copropietarios (cuentas
  // compartidas); lo enviamos una sola vez por dirección, con los nombres
  // de todos los propietarios que la comparten.
  const destinatarios = new Map<string, string[]>();
  for (const p of propietarios || []) {
    for (const correo of extraerCorreosValidos(p.email)) {
      const nombres = destinatarios.get(correo) || [];
      if (p.nombre && !nombres.includes(p.nombre)) nombres.push(p.nombre);
      destinatarios.set(correo, nombres);
    }
  }

  if (destinatarios.size === 0) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'propietario',
      destinatario_email: null,
      asunto: null,
      estado: 'omitido',
      detalle_error: `No hay propietarios con correo registrado para el inmueble Nº ${inmueble.numero_inmueble}.`,
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviados: 0, motivo: 'El inmueble no tiene propietarios con correo registrado.' });
  }

  // Preferencias del propietario (sql/032): solo recibe un correo por visita quien eligió «con cada visita».
  const prefs = await preferenciasDe(admin, cita.empresa_id, [...destinatarios.keys()]);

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

  const direccion = limpiarDireccion(inmueble.direccion);
  const ciudad = [inmueble.barrio, inmueble.ciudad].filter(Boolean).join(', ');
  const direccionCompleta = [direccion, ciudad].filter(Boolean).join(', ');

  const fechaTexto = formatearFecha(cita.fecha);
  const horaTexto = formatearHora(cita.hora_inicio.slice(0, 5));
  const reagendada = body.reagendada === true;
  // Tipo de gestión de esta cita (un inmueble publicado para arriendo y venta tiene una ficha por cada una).
  const gestion = /venta/i.test(String(inmueble.tipo_oferta || '')) ? 'venta' : /arriendo/i.test(String(inmueble.tipo_oferta || '')) ? 'arriendo' : '';
  const asunto = reagendada
    ? `Cambió la hora de una visita${gestion ? ` (${gestion})` : ''} en tu inmueble Nº ${inmueble.numero_inmueble}`
    : `Nueva visita${gestion ? ` (${gestion})` : ''} en tu inmueble Nº ${inmueble.numero_inmueble}`;

  const tieneCoordenadas =
    inmueble.latitud !== null && inmueble.latitud !== undefined && inmueble.longitud !== null && inmueble.longitud !== undefined;
  const wazeUrl = tieneCoordenadas
    ? `https://waze.com/ul?ll=${inmueble.latitud},${inmueble.longitud}&navigate=yes`
    : direccionCompleta
      ? `https://waze.com/ul?q=${encodeURIComponent(`${direccionCompleta}, Colombia`)}&navigate=yes`
      : null;
  const mapsUrl = tieneCoordenadas
    ? `https://www.google.com/maps/search/?api=1&query=${inmueble.latitud},${inmueble.longitud}`
    : direccionCompleta
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${direccionCompleta}, Colombia`)}`
      : null;
  const celularLimpio = asesorCelular ? asesorCelular.replace(/[^0-9]/g, '') : '';
  const mensajeWhatsapp = `Hola${asesorNombre ? ' ' + asesorNombre : ''}, te escribo por la visita agendada en mi inmueble Nº ${inmueble.numero_inmueble} el ${fechaTexto} a las ${horaTexto}.`;
  const whatsappUrl = celularLimpio ? `https://wa.me/${celularLimpio}?text=${encodeURIComponent(mensajeWhatsapp)}` : null;
  const llamarUrl = asesorCelular ? `tel:${asesorCelular.replace(/\s+/g, '')}` : null;

  const botones = [
    { texto: 'Ver el inmueble en nuestro sitio', url: enlaceInmueble(config, inmueble.numero_inmueble), variante: 'principal' as const },
    wazeUrl ? { texto: 'Cómo llegar con Waze', url: wazeUrl, variante: 'waze' as const } : null,
    mapsUrl ? { texto: 'Cómo llegar con Google Maps', url: mapsUrl, variante: 'mapa' as const } : null,
    whatsappUrl ? { texto: `Escribir a ${escaparHtml(asesorNombre) || 'tu asesor'} por WhatsApp`, url: whatsappUrl, variante: 'whatsapp' as const } : null,
    llamarUrl ? { texto: `Llamar a ${escaparHtml(asesorNombre) || 'tu asesor'}`, url: llamarUrl, variante: 'llamar' as const } : null,
  ].filter(Boolean) as { texto: string; url: string; variante: 'principal' | 'mapa' | 'waze' | 'llamar' | 'whatsapp' }[];

  let filasDatos = filaCorreo(marca, 'Inmueble', `Nº ${inmueble.numero_inmueble}`);
  if (gestion) filasDatos += filaCorreo(marca, 'Tipo de gestión', gestion === 'venta' ? 'Venta' : 'Arriendo');
  filasDatos += filaCorreo(marca, 'Fecha de la visita', fechaTexto);
  filasDatos += filaCorreo(marca, 'Hora', horaTexto);
  if (direccion) {
    filasDatos += filaCorreo(marca, 'Dirección', `${direccion}${ciudad ? `, ${ciudad}` : ''}`);
  }
  if (asesorNombre) {
    filasDatos += filaCorreo(marca, 'Asesor a cargo', `${asesorNombre}${asesorCelular ? ` · ${asesorCelular}` : ''}`);
  }

  // Invitación de calendario para el propietario — mismo evento (mismo UID)
  // que recibe el cliente, pero con un ATTENDEE distinto por cada correo de
  // propietario al que se le envía.
  const descripcionICS = [
    `Inmueble Nº ${inmueble.numero_inmueble}`,
    direccionCompleta || null,
    asesorNombre ? `Asesor: ${asesorNombre}${asesorCelular ? ' · ' + asesorCelular : ''}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  function construirIcs(nombrePropietario: string, destinatarioEnvio: string): string {
    return construirICS({
      metodo: 'REQUEST',
      uid: uidCalendarioCita(cita.id),
      secuencia: reagendada ? Math.floor(Date.now() / 1000) : 0,
      dtStart: aFechaICSUTC(cita.fecha, cita.hora_inicio),
      dtEnd: aFechaICSUTC(cita.fecha, cita.hora_fin || cita.hora_inicio),
      resumen: `Visita de cliente en tu inmueble Nº ${inmueble.numero_inmueble}`,
      descripcion: descripcionICS,
      ubicacion: direccionCompleta || undefined,
      organizadorNombre: config!.correo_remitente_nombre || config!.nombre_comercial || 'Agenda de citas',
      organizadorEmail: config!.correo_remitente_email!,
      asistenteNombre: nombrePropietario || destinatarioEnvio,
      asistenteEmail: destinatarioEnvio,
      conAlarmas: false,
    });
  }

  const dominioPublico = String(config?.dominio_publico || 'citas.patrimonios.co').replace(/[^a-zA-Z0-9.-]/g, '');
  const linkInforme = inmueble.token_informe_propietario ? `https://${dominioPublico}/propietario/${inmueble.token_informe_propietario}` : null;

  function construirHtml(nombrePropietario: string, destinatarioRealCorreo: string) {
    const pref = prefs.get(destinatarioRealCorreo.toLowerCase());
    const linkAvisos = pref ? urlPreferencias(config, pref.token) : null;
    const cuerpo = `<p>Hola ${escaparHtml(nombrePropietario) || ''}, ${reagendada ? 'te avisamos que una visita ya agendada cambió de hora; esta es la hora actual:' : 'te informamos que un cliente interesado visitará tu inmueble:'}</p><table style="width:100%;border-collapse:collapse;margin:18px 0 8px">${filasDatos}</table>
      ${linkAvisos ? `<div style="margin:22px 0 4px;padding:18px 18px 8px;background:#f4f4f4;border-radius:18px;text-align:center"><div style="font-family:Poppins,Arial,Helvetica,sans-serif;font-weight:600;font-size:17px;color:${marca.principal};margin-bottom:6px">Tú decides cuándo te avisamos</div><div style="font-size:14.5px;line-height:1.6;color:#4d4d4d;margin-bottom:6px">Elige cómo prefieres enterarte de las visitas y de las cancelaciones de tu inmueble: un aviso por cada una, un resumen semanal o un resumen mensual.</div>${botonCorreo(marca, { texto: 'Elegir cómo recibir mis avisos', url: linkAvisos, variante: 'principal' })}</div>` : ''}`;
    const botonesPropietario = [
      ...botones,
      linkInforme ? { texto: 'Ver el informe de mi inmueble', url: linkInforme, variante: 'contorno' as const } : null,
    ].filter(Boolean) as { texto: string; url: string; variante: 'principal' | 'contorno' | 'mapa' | 'waze' | 'llamar' | 'whatsapp' }[];
    const despues = `${prefs.get(destinatarioRealCorreo.toLowerCase())?.publicidad === true ? bloqueCaptacion(marca, linkAvisos || undefined) : ''}<p>Si tienes alguna pregunta sobre esta visita, comunícate directamente con el asesor a cargo usando los botones de arriba.</p>${pieLegal(marca, prefs.get(destinatarioRealCorreo.toLowerCase()) ? urlPreferencias(config, prefs.get(destinatarioRealCorreo.toLowerCase())!.token) : undefined)}`;
    return correoBase(marca, { etiqueta: `${reagendada ? 'Cambio de hora' : 'Nueva visita'}${gestion ? ` · Gestión de ${gestion}` : ''} · Inmueble Nº ${inmueble.numero_inmueble}`, motivo: reagendada ? 'Te escribimos porque una visita a tu inmueble cambió de hora. Por ahora te avisamos de cada novedad; puedes cambiarlo cuando quieras con el botón de abajo.' : 'Te escribimos porque alguien agendó una visita a tu inmueble. Por ahora te avisamos de cada visita; puedes cambiarlo cuando quieras con el botón de abajo.', titulo: reagendada ? 'Cambió la hora de una visita en tu inmueble' : 'Se agendó una visita en tu inmueble', tema: 'visitaprop', cuerpo, botones: botonesPropietario, despues, modoPruebas: modoPruebas, destinatarioReal: destinatarioRealCorreo });
  }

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
      destinatario_tipo: 'propietario',
      destinatario_email: null,
      asunto,
      estado: 'fallido',
      detalle_error: 'No se pudo leer la contraseña guardada: ' + (e instanceof Error ? e.message : String(e)),
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviados: 0, motivo: 'No se pudo leer la contraseña SMTP.' });
  }

  if (!password) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'propietario',
      destinatario_email: null,
      asunto,
      estado: 'omitido',
      detalle_error: 'No hay contraseña SMTP guardada todavía.',
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviados: 0, motivo: 'Falta guardar la contraseña SMTP.' });
  }

  const transporte = crearTransporte({
    host: config.correo_smtp_host,
    port: config.correo_smtp_puerto || 587,
    secure: config.correo_smtp_seguridad === 'ssl',
    auth: {
      user: config.correo_smtp_usuario || config.correo_remitente_email,
      pass: password,
    },
  });

  let enviados = 0;
  for (const [correoPropietario, nombres] of destinatarios) {
    const pref = prefs.get(correoPropietario.toLowerCase());
    if (pref && pref.frecuencia !== 'cada_cita') {
      await registrarLog(admin, {
        empresa_id: cita.empresa_id, cita_id: cita.id, destinatario_tipo: 'propietario', destinatario_email: correoPropietario, asunto,
        estado: 'omitido', detalle_error: `El propietario eligió ${pref.frecuencia === 'ninguna' ? 'no recibir correos' : 'recibir un resumen ' + pref.frecuencia}.`, modo_pruebas: modoPruebas,
      });
      continue;
    }
    if (pref && (reagendada ? pref.avisar_cambio === false : pref.avisar_nueva === false)) {
      await registrarLog(admin, {
        empresa_id: cita.empresa_id, cita_id: cita.id, destinatario_tipo: 'propietario', destinatario_email: correoPropietario, asunto,
        estado: 'omitido', detalle_error: `El propietario eligió no recibir el aviso de ${reagendada ? 'cambio de hora' : 'visita nueva'}.`, modo_pruebas: modoPruebas,
      });
      continue;
    }
    const nombrePropietario = nombres[0] || '';
    const destinatarioEnvio = modoPruebas ? buzon : correoPropietario;

    try {
      await transporte.sendMail({
        from: `${config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas'} <${config.correo_remitente_email}>`,
        to: destinatarioEnvio,
        subject: asunto,
        html: construirHtml(nombrePropietario, correoPropietario),
        // Cabecera estándar de baja: el correo la ofrece como «Cancelar suscripción», lo que evita que lo marquen como spam.
        ...(prefs.get(correoPropietario.toLowerCase()) ? { headers: { 'List-Unsubscribe': `<${urlPreferencias(config, prefs.get(correoPropietario.toLowerCase())!.token)}>` } } : {}),
        icalEvent: {
          method: 'REQUEST',
          filename: 'visita.ics',
          content: construirIcs(nombrePropietario, destinatarioEnvio),
        },
      });

      await registrarLog(admin, {
        empresa_id: cita.empresa_id,
        cita_id: cita.id,
        destinatario_tipo: 'propietario',
        destinatario_email: destinatarioEnvio,
        asunto,
        estado: 'enviado',
        modo_pruebas: modoPruebas,
      });
      enviados++;
    } catch (e) {
      await registrarLog(admin, {
        empresa_id: cita.empresa_id,
        cita_id: cita.id,
        destinatario_tipo: 'propietario',
        destinatario_email: destinatarioEnvio,
        asunto,
        estado: 'fallido',
        detalle_error: e instanceof Error ? e.message : String(e),
        modo_pruebas: modoPruebas,
      });
    }
  }

  return json({ ok: true, enviados, total_propietarios: destinatarios.size });
});
