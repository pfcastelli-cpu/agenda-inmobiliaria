// Edge Function: registrar-lead  (PÚBLICA, --no-verify-jwt; se protege con el secreto LEADS_SECRET)
// Recibe un lead ya extraído de un correo de portal (Ciencuadras, Metrocuadrado, Fincaraíz...) desde el lector de
// correos (Apps Script) y:
//   1) lo guarda UNA sola vez y resuelve su inmueble en la misma operación (agenda_lead_registrar, sql/110);
//   2) si todo es seguro, le envía al cliente el correo para agendar la visita.
// Interruptor de seguridad: mientras el secreto LEADS_ENVIAR_CORREO no sea «si», solo registra (útil para correr en
// paralelo con la macro vieja sin escribirle dos veces al cliente). El modo de pruebas de correo se respeta siempre.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { marcaCorreo } from '../_shared/marca-correo.ts';
import { crearTransporte } from '../_shared/transporte-correo.ts';
import { correoLead, type InmuebleLead } from '../_shared/lead-correo.ts';
import { portalDe } from '../_shared/anuncios.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const LEADS_SECRET = Deno.env.get('LEADS_SECRET') || '';
const ENVIAR = (Deno.env.get('LEADS_ENVIAR_CORREO') || '').toLowerCase() === 'si';

const json = (c: unknown, status = 200) =>
  new Response(JSON.stringify(c), { status, headers: { 'Content-Type': 'application/json' } });

function iguales(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const txt = (v: unknown, max: number) => String(v ?? '').slice(0, max);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);
  const secreto = req.headers.get('x-leads-secret') || '';
  if (!LEADS_SECRET || !iguales(secreto, LEADS_SECRET)) return json({ ok: false, error: 'No autorizado.' }, 401);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ ok: false, error: 'Cuerpo inválido.' }, 400); }

  const portal = txt(b.portal, 30);
  const mensajeId = txt(b.mensaje_id, 120);
  if (!portal || !mensajeId) return json({ ok: false, error: 'Faltan portal o mensaje_id.' }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: empresa } = await admin.from('agenda_empresas').select('id').eq('slug', txt(b.empresa_slug, 60) || 'patrimonios').maybeSingle();
  if (!empresa) return json({ ok: false, error: 'Empresa no encontrada.' }, 404);

  const fecha = b.recibido_en ? new Date(String(b.recibido_en)) : new Date();
  const { data: reg, error } = await admin.rpc('agenda_lead_registrar', {
    p_empresa_id: empresa.id, p_portal: portal, p_mensaje_id: mensajeId, p_buzon: txt(b.buzon, 120),
    p_recibido_en: isNaN(fecha.getTime()) ? new Date().toISOString() : fecha.toISOString(),
    p_nombre: txt(b.nombre, 200), p_telefono: txt(b.telefono, 40), p_email: txt(b.email, 254), p_mensaje: txt(b.mensaje, 1000),
    p_codigo_portal: txt(b.codigo_portal, 80), p_url_portal: txt(b.url_portal, 1000), p_operacion: txt(b.operacion, 20),
  });
  if (error || !reg) return json({ ok: false, error: 'No se pudo registrar el lead.', detalle: error?.message }, 500);

  // Si el lead ya estaba pero sin la dirección del anuncio, se completa (el lector no la sacaba de todos los portales).
  const enlace = txt(b.url_portal, 1000);
  if (reg.ya_existia && portalDe(enlace) === portal) {
    await admin.from('agenda_leads').update({ url_portal: enlace, anuncio_estado: null, anuncio_revisado_en: null })
      .eq('empresa_id', empresa.id).eq('id', reg.id).or('url_portal.is.null,url_portal.eq.');
  }

  const resp = { ok: true, id: reg.id, estado: reg.estado, motivo: reg.motivo ?? null, ya_existia: !!reg.ya_existia, enviado: false };
  if (!reg.enviar) return json(resp);
  if (!ENVIAR) return json({ ...resp, motivo: 'Registrado; el envío de correos está apagado (LEADS_ENVIAR_CORREO).' });

  const { data: config } = await admin.from('agenda_configuracion')
    .select('correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_smtp_password_secret_id, correo_modo_pruebas, correo_pruebas_destino, imagen_correo_url, logo_url, color_principal, color_accion, contacto_empresa, correo_contacto, telefono, nombre_comercial, dominio_publico, plantilla_enlace_inmueble, consignar_url, empresa:agenda_empresas(slug)')
    .eq('empresa_id', empresa.id).maybeSingle();

  const log = async (estado: 'enviado' | 'fallido' | 'omitido', destino: string | null, asunto: string | null, detalle: string | null, pruebas: boolean) => {
    try {
      await admin.from('agenda_correos_log').insert({ empresa_id: empresa.id, cita_id: null, destinatario_tipo: 'cliente', destinatario_email: destino, asunto, estado, detalle_error: detalle, modo_pruebas: pruebas });
    } catch { /* el registro del intento no debe tumbar la respuesta */ }
  };

  const modoPruebas = config?.correo_modo_pruebas !== false;
  const real = txt(b.email, 254).trim().toLowerCase();
  const destino = modoPruebas ? String(config?.correo_pruebas_destino || '').trim() : real;
  if (!config?.correo_smtp_host || !config?.correo_smtp_password_secret_id || !destino) {
    await log('omitido', destino || null, null, 'Correo no configurado o sin destinatario.', modoPruebas);
    await admin.rpc('agenda_lead_marcar_envio', { p_id: reg.id, p_ok: false, p_error: 'Correo no configurado o sin destinatario.' });
    return json({ ...resp, estado: 'error', motivo: 'Correo no configurado.' });
  }

  try {
    const { data: pw, error: ePw } = await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: empresa.id });
    if (ePw || !pw) throw new Error('No se pudo leer la contraseña de correo.');
    const marca = marcaCorreo(config);
    const wa = String((config?.contacto_empresa as Record<string, unknown> | null)?.whatsapp ?? '').replace(/\D/g, '');
    const { asunto, html } = correoLead({
      config, marca, nombre: txt(b.nombre, 200), inmueble: reg.inmueble as InmuebleLead, whatsapp: wa,
      modoPruebas, destinatarioReal: modoPruebas ? real : undefined,
    });
    const transporte = crearTransporte({
      host: config.correo_smtp_host, port: config.correo_smtp_puerto || 587, secure: config.correo_smtp_seguridad === 'ssl',
      auth: { user: config.correo_smtp_usuario || config.correo_remitente_email, pass: pw as string },
    });
    const nombreRemitente = config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas';
    await transporte.sendMail({ from: `${nombreRemitente} <${config.correo_remitente_email}>`, to: destino, subject: modoPruebas ? `[PRUEBA] ${asunto}` : asunto, html });
    await log('enviado', destino, asunto, null, modoPruebas);
    await admin.rpc('agenda_lead_marcar_envio', { p_id: reg.id, p_ok: true });
    return json({ ...resp, estado: 'enviado', enviado: true, modo_pruebas: modoPruebas });
  } catch (e) {
    const detalle = e instanceof Error ? e.message : String(e);
    await log('fallido', destino, null, detalle, modoPruebas);
    await admin.rpc('agenda_lead_marcar_envio', { p_id: reg.id, p_ok: false, p_error: detalle });
    return json({ ...resp, estado: 'error', motivo: 'Falló el envío del correo.' });
  }
});
