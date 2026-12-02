// Edge Function: avisar-arrendatario
// Botón "Informar al arrendatario" de una cita de visita sobre un inmueble con estado CRM
// "Rentando" (arrendatario viviendo adentro). Envía al arrendatario un correo con la fecha,
// la hora y el asesor a cargo. No revela nombre ni datos del cliente que visita.
// Requiere sesión: el llamador debe ser un miembro activo de la empresa de la cita. El
// destinatario sale siempre de agenda_arrendatarios (nunca del cuerpo de la solicitud).
// Con { recordatorio: true } (solo llamada interna; la hace recordar-arrendatario) manda en cambio un recordatorio de
// UNA visita sin confirmar, una sola vez (marca arrendatario_recordado_en).
// También la llama enviar-correo-cita al agendar una visita en un inmueble Rentando (llamada interna con la
// service role: el aviso al arrendatario sale solo, sin que el asesor tenga que acordarse del botón).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { enlaceInmueble, marcaCorreo } from '../_shared/marca-correo.ts';
import { botonConfirmarAsistencia, correoVisita, enlaceVisita } from '../_shared/visita-correo.ts';
import { crearTransporte } from '../_shared/transporte-correo.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SITIO_URL = 'https://citas.patrimonios.co';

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

// Cómo llamar al inmueble según su tipo: una oficina o un local no son una "vivienda".
function sustantivo(tipo: string | null | undefined): { n: string; el: string } {
  switch (String(tipo || '').trim().toUpperCase()) {
    case 'APARTAMENTO':
    case 'CASA':
    case 'APARTAESTUDIO':
      return { n: 'vivienda', el: 'la vivienda' };
    case 'OFICINA':
      return { n: 'oficina', el: 'la oficina' };
    case 'LOCAL':
      return { n: 'local', el: 'el local' };
    case 'CONSULTORIO':
      return { n: 'consultorio', el: 'el consultorio' };
    case 'BODEGA':
      return { n: 'bodega', el: 'la bodega' };
    case 'LOTE':
      return { n: 'lote', el: 'el lote' };
    default:
      return { n: 'inmueble', el: 'el inmueble' };
  }
}

function formatearFecha(fecha: string) {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function formatearHora(hora: string) {
  const [h, m] = hora.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'p. m.' : 'a. m.'}`;
}

// Mismo recorte de dirección que los demás correos: sin torre/apto/oficina.
const REGEX_UNIDAD_INTERNA =
  /\b(AP|APTO|APT|APARTAMENTO|CS|CASA|IN|INT|INTERIOR|PISO|T|TORRE|TO|BLOQUE|BQ|BL|OF|OFC|OFICINA|MZ|MANZANA|CONJ|CON|DP|CONS|CONSULTORIO|LC|LOCAL(ES)?|L)\s*\d+\b/gi;
function limpiarDireccion(d: string | null | undefined): string {
  if (!d) return '';
  return d.replace(REGEX_UNIDAD_INTERNA, ' ').replace(/[,-]{2,}/g, ',').replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').replace(/^[\s,-]+|[\s,-]+$/g, '').trim();
}

async function registrarLog(
  admin: ReturnType<typeof createClient>,
  fila: {
    empresa_id: string;
    cita_id: string;
    destinatario_email: string | null;
    asunto: string | null;
    estado: 'enviado' | 'fallido' | 'omitido';
    detalle_error?: string | null;
    modo_pruebas: boolean;
  },
) {
  try {
    await admin.from('agenda_correos_log').insert({
      ...fila,
      destinatario_tipo: 'arrendatario',
      detalle_error: fila.detalle_error ?? null,
    });
  } catch {
    // Si ni el registro se puede guardar, no hay nada más que hacer aquí.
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
  const recordatorio = body.recordatorio === true;
  if (!citaId) return json({ ok: false, error: 'Falta cita_id.' }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const interno = jwt.length > 20 && jwt === SERVICE_ROLE_KEY;
  const { data: usuarioData } = interno ? { data: null } : await admin.auth.getUser(jwt);
  const usuario = usuarioData?.user ?? null;
  if (!interno && !usuario) return json({ ok: false, error: 'Sesión no válida.' }, 401);

  const { data: cita } = await admin
    .from('agenda_citas')
    .select('id, empresa_id, inmueble_id, asesor_id, fecha, hora_inicio, tipo_cita, estado, token_arrendatario, arrendatario_avisado_en, arrendatario_confirmado_en, arrendatario_recordado_en')
    .eq('id', citaId)
    .maybeSingle();
  if (!cita) return json({ ok: false, error: 'Cita no encontrada.' }, 404);

  if (!interno && usuario) {
    const { data: miembro } = await admin
      .from('agenda_miembros')
      .select('usuario_id')
      .eq('empresa_id', cita.empresa_id)
      .eq('usuario_id', usuario.id)
      .eq('activo', true)
      .maybeSingle();
    if (!miembro) return json({ ok: false, error: 'No perteneces a esta empresa.' }, 403);
  }

  if (recordatorio && !interno) return json({ ok: false, error: 'Los recordatorios solo los envía el sistema.' }, 403);
  if (recordatorio && (cita.arrendatario_confirmado_en || cita.arrendatario_recordado_en)) {
    return json({ ok: true, enviado: false, motivo: 'La visita ya está confirmada o ya se le recordó al arrendatario.' });
  }
  if (!recordatorio && interno && cita.arrendatario_avisado_en && Date.now() - new Date(cita.arrendatario_avisado_en).getTime() < 120000) {
    return json({ ok: true, enviado: false, motivo: 'El arrendatario ya recibió este aviso hace instantes.' });
  }

  if (cita.estado === 'cancelada' || cita.tipo_cita !== 'visita_cliente' || !cita.inmueble_id) {
    return json({ ok: true, enviado: false, motivo: 'Solo se informa de visitas de clientes activas sobre un inmueble.' });
  }

  const { data: inmueble } = await admin
    .from('agenda_inmuebles')
    .select('numero_inmueble, direccion, barrio, ciudad, estado_crm, tipo_inmueble, token_arrendatario, sin_aviso_arrendatario')
    .eq('id', cita.inmueble_id)
    .maybeSingle();
  if (inmueble?.sin_aviso_arrendatario === true) {
    return json({ ok: true, enviado: false, motivo: 'Este inmueble está marcado para no avisar al arrendatario.' });
  }
  if (!inmueble || String(inmueble.estado_crm || '').trim().toLowerCase() !== 'rentando') {
    return json({ ok: true, enviado: false, motivo: 'Este inmueble no está rentando; no se informa al arrendatario.' });
  }

  const { data: config } = await admin
    .from('agenda_configuracion')
    .select(
      'correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_modo_pruebas, correo_pruebas_destino, imagen_correo_url, logo_url, color_principal, color_accion, plantilla_enlace_inmueble, dominio_publico, contacto_empresa, correo_contacto, telefono, nombre_comercial, empresa:agenda_empresas(slug)',
    )
    .eq('empresa_id', cita.empresa_id)
    .maybeSingle();
  const marca = marcaCorreo(config);
  const modoPruebas = config?.correo_modo_pruebas !== false;

  const { data: arrendatario } = await admin
    .from('agenda_arrendatarios')
    .select('nombre, email')
    .eq('empresa_id', cita.empresa_id)
    .eq('numero_inmueble', inmueble.numero_inmueble)
    .maybeSingle();
  let correos = String(arrendatario?.email || '')
    .split(/[;,\s]+/)
    .map((c) => c.trim())
    .filter((c) => /\S+@\S+\.\S+/.test(c));
  // En modo de pruebas, aunque el inmueble no tenga correo de arrendatario se manda igual al correo de
  // pruebas, para poder ver cómo le llegaría.
  if (!correos.length && modoPruebas && config?.correo_pruebas_destino) correos = ['(este inmueble no tiene correo de arrendatario registrado)'];
  if (!correos.length) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_email: null,
      asunto: recordatorio ? `Recordatorio: confirma tu visita · Inmueble ${inmueble.numero_inmueble}` : null,
      estado: 'omitido',
      detalle_error: `No hay correo de arrendatario para el inmueble Nº ${inmueble.numero_inmueble}.`,
      modo_pruebas: modoPruebas,
    });
    return json({
      ok: true,
      enviado: false,
      motivo: `No hay correo registrado del arrendatario del inmueble Nº ${inmueble.numero_inmueble}. Avísale directamente.`,
    });
  }

  if (!config?.correo_smtp_host || !config.correo_remitente_email) {
    return json({ ok: true, enviado: false, motivo: 'El correo de la empresa no está configurado.' });
  }
  const { data: password } = await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: cita.empresa_id });
  if (!password) {
    return json({ ok: true, enviado: false, motivo: 'Falta guardar la contraseña SMTP.' });
  }

  let asesorNombre = '';
  let asesorCelular = '';
  if (cita.asesor_id) {
    const { data: asesor } = await admin.from('agenda_asesores').select('nombre, celular').eq('id', cita.asesor_id).maybeSingle();
    asesorNombre = asesor?.nombre || '';
    asesorCelular = asesor?.celular || '';
  }

  const direccion = limpiarDireccion(inmueble.direccion);
  const sust = sustantivo(inmueble.tipo_inmueble);
  const ciudad = [inmueble.barrio, inmueble.ciudad].filter(Boolean).join(', ');
  const fechaTexto = formatearFecha(cita.fecha);
  const horaTexto = formatearHora(cita.hora_inicio.slice(0, 5));
  // Un solo enlace por inmueble y el mismo asunto en todos los avisos (el correo los agrupa en una conversación):
  // cada aviso lista TODAS las visitas próximas, para no obligar al arrendatario a negociar una por una.
  const hoyBogota = new Date().toLocaleString('sv-SE', { timeZone: 'America/Bogota' }).slice(0, 10);
  const { data: proximasRaw } = await admin
    .from('agenda_citas')
    .select('id, fecha, hora_inicio, token_arrendatario, arrendatario_confirmado_en')
    .eq('inmueble_id', cita.inmueble_id)
    .eq('tipo_cita', 'visita_cliente')
    .neq('estado', 'cancelada')
    .gte('fecha', hoyBogota)
    .order('fecha', { ascending: true })
    .order('hora_inicio', { ascending: true });
  // Recordatorio: solo la visita sin confirmar (no la lista completa).
  const proximas = (recordatorio ? (proximasRaw || []).filter((c) => c.id === cita.id) : (proximasRaw || [])).slice(0, 12);
  if (!proximas.some((c) => c.id === cita.id)) proximas.push({ id: cita.id, fecha: cita.fecha, hora_inicio: cita.hora_inicio, token_arrendatario: cita.token_arrendatario, arrendatario_confirmado_en: cita.arrendatario_confirmado_en ?? null });
  const varias = proximas.length > 1;
  const asunto = recordatorio
    ? `Recordatorio: confirma tu visita · Inmueble ${inmueble.numero_inmueble}`
    : `Visitas programadas en tu ${sust.n} · Inmueble ${inmueble.numero_inmueble}`;
  const nombre = escaparHtml(arrendatario?.nombre || '');
  const enlacePortal = `${SITIO_URL}/arrendatario/${inmueble.token_arrendatario || cita.token_arrendatario}`;
  // Botones para hablar con el asesor sin buscar su número (WhatsApp con mensaje listo y llamada).
  const celularDigitos = asesorCelular.replace(/\D/g, '');
  const celularWa = celularDigitos.length === 10 && celularDigitos.startsWith('3') ? '57' + celularDigitos : celularDigitos;
  const enlaceSitio = enlaceInmueble(config, inmueble.numero_inmueble);
  const lugarTexto = [direccion, ciudad].filter(Boolean).join(', ').replace(/\.+$/, '');
  const remitenteNombre = config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas';

  const html = (destinatarioReal: string) => correoVisita(marca, {
    tema: 'arrendatario',
    titulo: recordatorio ? 'Confirma tu visita' : varias ? `Tienes ${proximas.length} visitas programadas` : 'Tienes una visita programada',
    preheader: recordatorio ? `Inmueble ${inmueble.numero_inmueble}. Aún no nos confirmas la visita: toca el botón.` : `Inmueble ${inmueble.numero_inmueble}. Confírmanos que estarás con el botón de cada visita.`,
    modoPruebas, destinatarioReal,
    cuerpo: `<p style="margin:0 0 12px">Hola${nombre ? ' ' + nombre : ''}. ${recordatorio ? `Tu ${sust.n} tiene una visita próxima y <b>aún no nos has confirmado que estarás.</b> Toca «Confirmo que estaré» para avisarnos.` : `Para cada visita, toca <b>«Confirmo que estaré»</b>. Así sabemos que ${sust.el} estará listo y el asesor no pierde el viaje.`}</p>
      <p style="margin:0 0 12px"><b>Inmueble ${inmueble.numero_inmueble}</b><br>${escaparHtml(lugarTexto)}</p>
      <p style="margin:0">El asesor llegará a la hora acordada y tiene otra cita después, por lo que no puede esperar. Ten el inmueble listo a esa hora.</p>`,
    boton: recordatorio ? undefined : { texto: 'Organizar mis visitas y horarios', url: enlacePortal },
    etiqueta: `${recordatorio ? 'Recordatorio de visita' : 'Aviso de visita'} · Inmueble ${inmueble.numero_inmueble}`,
    motivo: recordatorio ? 'Te enviamos este recordatorio porque tienes una visita próxima que aún no has confirmado.' : 'Te escribimos porque se agendó una visita a tu inmueble. Este aviso sale automáticamente cuando se agenda.',
    despues: `${proximas.map((c, i) => { const [a, m, d] = c.fecha.split('-').map(Number); const f = new Date(a, m - 1, d); const dia = f.toLocaleDateString('es-CO', { weekday: 'long' }); const mes = f.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }); return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:2px solid ${marca.principal};border-radius:14px;margin:0 0 18px;overflow:hidden"><tr><td style="background:${marca.principal};color:#ffffff;padding:12px 16px"><div style="font-size:13px;letter-spacing:.6px;text-transform:uppercase">Visita ${i + 1} de ${proximas.length}${c.id === cita.id && !recordatorio && varias ? ' · nueva' : ''}</div><div style="font-size:24px;font-weight:700;line-height:1.2;text-transform:capitalize">${escaparHtml(dia)} ${d}</div><div style="font-size:15px;text-transform:capitalize">de ${escaparHtml(mes)}</div></td></tr><tr><td style="padding:14px 16px"><div style="font-size:30px;font-weight:700;color:${marca.principal}">${escaparHtml(formatearHora(c.hora_inicio.slice(0, 5)))}</div>
        ${c.arrendatario_confirmado_en ? '<div style="font-size:14px;font-weight:700;margin-top:6px">✔ Ya confirmaste esta visita</div>' : `<div style="margin-top:6px">${botonConfirmarAsistencia(`${SITIO_URL}/arrendatario/${c.token_arrendatario}?accion=confirmar`, marca)}</div>`}
        ${enlaceVisita(`${SITIO_URL}/arrendatario/${c.token_arrendatario}?accion=otra_hora`, '🕐 No puedo a esa hora: sugerir otra', marca)}
        ${enlaceVisita(`${SITIO_URL}/arrendatario/${c.token_arrendatario}?accion=dia&fecha=${c.fecha}`, '🗓️ No puedo ese día: sugerir otro día', marca)}</td></tr></table>`; }).join('')}
      ${enlaceVisita(`${enlacePortal}?accion=pausa`, '⏸️ No puedo recibir visitas por un tiempo', marca)}
      <p style="margin:0 0 10px">Desde tu agenda puedes cambiar una hora, ajustar varios días o pausar visitas hasta por 14 días. Avisaremos a los interesados afectados para que elijan otro horario dentro de un plazo. Si no responden, la visita se cancela.</p>
      ${asesorNombre ? `<p style="margin:0">Asesor: <b>${escaparHtml(asesorNombre)}</b></p>` : ''}
      ${celularWa.length >= 11 ? enlaceVisita(`https://wa.me/${celularWa}`, 'Escribir al asesor', marca) + enlaceVisita(`tel:+${celularWa}`, 'Llamar al asesor', marca) : ''}
      ${enlaceVisita(enlaceSitio, 'Ver la ficha del inmueble', marca)}
      <p style="font-size:12px;margin:10px 0 0">Este enlace es personal. No lo compartas.</p>`,
  });

  // Recordatorio: se reserva la marca ANTES de enviar para que dos corridas seguidas no manden el correo dos veces.
  if (recordatorio) {
    const { data: reservada } = await admin
      .from('agenda_citas')
      .update({ arrendatario_recordado_en: new Date().toISOString() })
      .eq('id', cita.id)
      .is('arrendatario_recordado_en', null)
      .is('arrendatario_confirmado_en', null)
      .select('id');
    if (!reservada?.length) return json({ ok: true, enviado: false, motivo: 'La visita ya está confirmada o ya se le recordó al arrendatario.' });
  }

  const transporte = crearTransporte({
    host: config.correo_smtp_host,
    port: config.correo_smtp_puerto || 587,
    secure: config.correo_smtp_seguridad === 'ssl',
    auth: { user: config.correo_smtp_usuario || config.correo_remitente_email, pass: password as string },
  });

  let enviados = 0;
  for (const correo of correos) {
    const destino = modoPruebas ? config.correo_pruebas_destino || correo : correo;
    try {
      await transporte.sendMail({
        from: `${remitenteNombre} <${config.correo_remitente_email}>`,
        to: destino,
        subject: asunto,
        html: html(correo),
      });
      await registrarLog(admin, {
        empresa_id: cita.empresa_id,
        cita_id: cita.id,
        destinatario_email: destino,
        asunto,
        estado: 'enviado',
        modo_pruebas: modoPruebas,
      });
      enviados++;
    } catch (e) {
      await registrarLog(admin, {
        empresa_id: cita.empresa_id,
        cita_id: cita.id,
        destinatario_email: destino,
        asunto,
        estado: 'fallido',
        detalle_error: e instanceof Error ? e.message : String(e),
        modo_pruebas: modoPruebas,
      });
    }
  }

  if (!enviados) {
    if (recordatorio) await admin.from('agenda_citas').update({ arrendatario_recordado_en: null }).eq('id', cita.id);
    return json({ ok: true, enviado: false, motivo: 'Falló el envío del correo. Revisa la bitácora de correos.' });
  }
  if (recordatorio) return json({ ok: true, enviado: true, enviados, recordatorio: true });
  await admin
    .from('agenda_citas')
    .update({ arrendatario_avisado_en: new Date().toISOString(), arrendatario_avisado_por: usuario?.id ?? null })
    .in('id', proximas.map((c) => c.id)); // el correo lista todas las visitas próximas: todas quedan avisadas (y reciben recordatorio)
  return json({ ok: true, enviado: true, enviados });
});
