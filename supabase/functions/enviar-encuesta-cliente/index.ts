import { buzonPruebas } from '../_shared/destino-cita.ts';
// Edge Function: enviar-encuesta-cliente
// Se dispara justo después de marcar una cita como "Realizada" desde la
// agenda interna (igual que enviar-correo-cita/enviar-correo-propietario: sin
// sesión, no bloquea la confirmación visual, y solo actúa sobre la cita que
// se le pasa por id). Le pide al cliente, por correo, que califique la
// visita y deje un comentario — la otra mitad de "capturar el concepto del
// cliente" junto con el comentario que el asesor ya puede dejar al marcar la
// cita como realizada (columna feedback_cliente, agenda_citas).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { encabezadoImagen, marcaCorreo, pieContacto } from '../_shared/marca-correo.ts';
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

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: cita, error: errorCita } = await admin
    .from('agenda_citas')
    .select('id, empresa_id, inmueble_id, fecha, tipo_cita, cliente_nombre, cliente_email, estado, es_prueba')
    .eq('id', citaId)
    .maybeSingle();

  if (errorCita || !cita) return json({ ok: false, error: 'No se encontró esa cita.' }, 404);

  if (cita.tipo_cita !== 'visita_cliente') {
    return json({ ok: true, enviado: false, motivo: 'Este tipo de cita no envía encuesta.' });
  }
  if (!cita.cliente_email) {
    return json({ ok: true, enviado: false, motivo: 'La cita no tiene correo de cliente guardado.' });
  }

  // Una sola encuesta enviada por visita (el envío automático corre cada pocos minutos): la marca `enviada_en` de la
  // encuesta es la fuente de verdad. `forzar: true` permite reenviar.
  // Reenviar a la fuerza solo lo puede pedir alguien con sesión (o el propio servidor), no un visitante.
  let forzar = false;
  if (body.forzar === true) {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (jwt && jwt === SERVICE_ROLE_KEY) forzar = true;
    else if (jwt) {
      const { data: quien } = await admin.auth.getUser(jwt);
      forzar = !!quien?.user;
    }
  }
  if (!forzar) {
    const { data: previa } = await admin.from('agenda_encuestas_cliente').select('enviada_en').eq('cita_id', cita.id).maybeSingle();
    if (previa?.enviada_en) return json({ ok: true, enviado: false, motivo: 'La encuesta de esta visita ya se envió.' });
  }

  const { data: config } = await admin
    .from('agenda_configuracion')
    .select(
      'correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_smtp_password_secret_id, correo_modo_pruebas, correo_pruebas_destino, dominio_publico, imagen_correo_url, logo_url, color_principal, color_accion, contacto_empresa, correo_contacto, telefono, nombre_comercial, empresa:agenda_empresas(slug)',
    )
    .eq('empresa_id', cita.empresa_id)
    .maybeSingle();
  const marca = marcaCorreo(config);

  const modoPruebas = config?.correo_modo_pruebas !== false;
  const buzon = buzonPruebas(config?.correo_pruebas_destino);
  if (modoPruebas && !buzon) return json({ ok: false, error: 'Configura un único correo de pruebas válido. No se envió el aviso.' }, 409);
  if (cita.estado === 'cancelada') return json({ ok: true, enviado: false, motivo: 'La cita está cancelada: no se envía encuesta.' });
  if (cita.es_prueba && !modoPruebas) return json({ ok: true, enviado: false, motivo: 'Cita de prueba: no se escribe a correos reales.' });
  const asunto = '¿Cómo te pareció el inmueble?';

  if (!config?.correo_smtp_host || !config?.correo_smtp_password_secret_id) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'encuesta_cliente',
      destinatario_email: null,
      asunto,
      estado: 'omitido',
      detalle_error: 'Todavía no se ha guardado la configuración de correo (host o contraseña faltante).',
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviado: false, motivo: 'Correo no configurado todavía.' });
  }

  // Una encuesta por cita (cita_id es único): si ya existe la reutilizamos en
  // vez de crear otra, para que el link de un reenvío no cambie.
  let token: string;
  const { data: existente } = await admin
    .from('agenda_encuestas_cliente')
    .select('token')
    .eq('cita_id', cita.id)
    .maybeSingle();

  if (existente) {
    token = existente.token;
  } else {
    const { data: nueva, error: errorInsert } = await admin
      .from('agenda_encuestas_cliente')
      .insert({ cita_id: cita.id, inmueble_id: cita.inmueble_id, empresa_id: cita.empresa_id })
      .select('token')
      .single();
    if (errorInsert || !nueva) {
      await registrarLog(admin, {
        empresa_id: cita.empresa_id,
        cita_id: cita.id,
        destinatario_tipo: 'encuesta_cliente',
        destinatario_email: null,
        asunto,
        estado: 'fallido',
        detalle_error: 'No se pudo crear el registro de la encuesta: ' + (errorInsert?.message || ''),
        modo_pruebas: modoPruebas,
      });
      return json({ ok: true, enviado: false, motivo: 'No se pudo crear la encuesta.' });
    }
    token = nueva.token;
  }

  const dominio = config.dominio_publico || 'citas.patrimonios.co';
  const linkOpinion = `https://${dominio}/opinion/${token}`;

  let password: string | null = null;
  try {
    const { data: pw, error: errorPw } = await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: cita.empresa_id });
    if (errorPw) throw errorPw;
    password = pw as string;
  } catch (e) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'encuesta_cliente',
      destinatario_email: null,
      asunto,
      estado: 'fallido',
      detalle_error: 'No se pudo leer la contraseña guardada: ' + (e instanceof Error ? e.message : String(e)),
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviado: false, motivo: 'No se pudo leer la contraseña SMTP.' });
  }

  if (!password) {
    return json({ ok: true, enviado: false, motivo: 'Falta guardar la contraseña SMTP.' });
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

  const destinatarioEnvio = modoPruebas ? buzon : cita.cliente_email;
  const bannerPruebas = modoPruebas
    ? `<div style="background:#FEF3C7;color:#92400E;padding:12px 16px;border-radius:8px;margin-bottom:16px;font-size:13px;font-weight:600">
        MODO DE PRUEBAS — este correo iba dirigido en realidad a: ${escaparHtml(cita.cliente_email)}
      </div>`
    : '';

  const html = `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#ffffff;font-family:Poppins,Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:28px 16px">
  ${bannerPruebas}
  <div style="background:#ffffff;border-radius:24px;overflow:hidden;border:1px solid #e5e7eb">
    ${encabezadoImagen(marca, 'Tu opinión sobre la visita', 'opinion')}
    <div style="padding:28px 26px;text-align:center">
    <h1 style="color:${marca.principal};font-size:26px;line-height:1.25;font-family:Poppins,Arial,Helvetica,sans-serif;font-weight:600;letter-spacing:-.01em;margin:0 0 10px">¿Cómo te pareció el inmueble? 🏡</h1>
    <p style="color:#4d4d4d;text-align:justify;font-size:15px;line-height:1.65;margin:0 0 22px">Hola${cita.cliente_nombre ? ' ' + escaparHtml(cita.cliente_nombre) : ''}, gracias por visitar el inmueble. Toca la opción que mejor describa lo que sentiste y te llevamos a un formulario cortico con tu respuesta ya marcada. Tu opinión nos ayuda a mejorar nuestro servicio.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${[
        ['me_gusto_mucho', '😍', 'Me gustó mucho'],
        ['me_gusto', '🙂', 'Me gustó'],
        ['no_seguro', '😐', 'No estoy seguro'],
        ['no_me_gusto', '🙁', 'No me gustó'],
      ].map(([valor, emoji, texto]) => `<tr><td style="padding:5px 0"><table role="presentation" width="100%" align="center" cellpadding="0" cellspacing="0" border="0" style="max-width:380px;margin:0 auto"><tr><td align="center" bgcolor="#ffffff" style="border-radius:999px;border:1px solid ${marca.principal}"><a href="${linkOpinion}?impresion=${valor}" target="_blank" style="display:block;padding:12px 18px;font-family:Poppins,Arial,Helvetica,sans-serif;font-size:14px;font-weight:600;color:${marca.principal};text-decoration:none;border-radius:999px">${emoji}&nbsp;&nbsp;${texto}</a></td></tr></table></td></tr>`).join('')}
    </table>
    </div>
  </div>
  <p style="text-align:center;color:#6b6b6b;font-size:11.5px;margin-top:18px">${escaparHtml(config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas')}</p>
  ${pieContacto(marca)}
</div>
</body>
</html>`;

  try {
    await transporte.sendMail({
      from: `${config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas'} <${config.correo_remitente_email}>`,
      to: destinatarioEnvio,
      subject: asunto,
      html,
    });
    await admin.from('agenda_encuestas_cliente').update({ enviada_en: new Date().toISOString() }).eq('cita_id', cita.id);
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'encuesta_cliente',
      destinatario_email: destinatarioEnvio,
      asunto,
      estado: 'enviado',
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviado: true });
  } catch (e) {
    await registrarLog(admin, {
      empresa_id: cita.empresa_id,
      cita_id: cita.id,
      destinatario_tipo: 'encuesta_cliente',
      destinatario_email: destinatarioEnvio,
      asunto,
      estado: 'fallido',
      detalle_error: e instanceof Error ? e.message : String(e),
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, enviado: false, motivo: 'Falló el envío SMTP.' });
  }
});
