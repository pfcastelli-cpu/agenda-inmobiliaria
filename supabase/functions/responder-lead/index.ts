// Edge Function: responder-lead   (lleva JWT: NO usar --no-verify-jwt)
// Correo «ese inmueble ya no está disponible, mira estas opciones» a quien escribió por un portal. Requiere sql/133 y 134.
//   { lead_id, numeros: [n, ...] (1 a 4), enviar: false|true }  →  { ok, asunto, html, destinatario, modo_pruebas }
// Con { lead_id, invitar: true, enviar } manda el correo «agenda tu visita» del inmueble por el que escribió.
// Con enviar=false solo devuelve la vista previa. Quien llama: administrador o coordinador activo de la empresa del lead.
// Se envía UNA sola vez por lead y respeta correo_modo_pruebas. Un envío de prueba no gasta ese único envío.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { marcaCorreo } from '../_shared/marca-correo.ts';
import { crearTransporte } from '../_shared/transporte-correo.ts';
import { correoAlternativas } from '../_shared/lead-opciones-correo.ts';
import { correoLead } from '../_shared/lead-correo.ts';
import { registrarFallo } from '../_shared/fallos.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const ESTADOS = ['sin_inmueble', 'ambiguo', 'revisar', 'no_disponible'];
const CORREO = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  let empresaId = '';
  try {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = await admin.auth.getUser(jwt);
    if (!u?.user) return json({ error: 'Sin sesión' }, 401);

    const b = await req.json().catch(() => ({}));
    if (!/^[0-9a-f-]{36}$/i.test(String(b.lead_id || ''))) return json({ error: 'Falta el lead' }, 400);
    const numeros = [...new Set((Array.isArray(b.numeros) ? b.numeros : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0))] as number[];
    const invitar = b.invitar === true;
    if (!invitar && (numeros.length < 1 || numeros.length > 4)) return json({ error: 'Elige entre 1 y 4 inmuebles.' }, 400);

    const { data: lead } = await admin.from('agenda_leads')
      .select('id, empresa_id, nombre, email, estado, numero_inmueble, opciones_enviadas_en, atendido_en, atendido_por, token_busqueda, correo_enviado_en').eq('id', b.lead_id).maybeSingle();
    if (!lead) return json({ error: 'No se encontró el lead' }, 404);
    empresaId = lead.empresa_id;
    const { data: m } = await admin.from('agenda_miembros').select('rol').eq('empresa_id', empresaId).eq('usuario_id', u.user.id).eq('activo', true).maybeSingle();
    if (!m || !['administrador', 'coordinador'].includes(m.rol)) return json({ error: 'Sin permiso' }, 403);
    if (invitar) {
      if (lead.estado !== 'nuevo' || !lead.numero_inmueble) return json({ error: 'Este lead no admite el correo para agendar.' }, 409);
      if (lead.correo_enviado_en) return json({ error: 'A esta persona ya se le envió el correo para agendar.' }, 409);
    } else if (!ESTADOS.includes(lead.estado)) return json({ error: 'Este lead no admite el correo de alternativas.' }, 409);
    if (!invitar && lead.opciones_enviadas_en) return json({ error: 'A esta persona ya se le enviaron opciones.' }, 409);
    const real = String(lead.email || '').trim().toLowerCase();
    if (!CORREO.test(real)) return json({ error: 'El lead no tiene un correo válido.' }, 409);

    const { data: inmuebles } = await admin.from('agenda_inmuebles')
      .select('numero_inmueble, ciudad, barrio, localidad, tipo_inmueble, tipo_oferta, habitaciones, banos, parqueaderos, valor_canon, valor_venta')
      .eq('empresa_id', empresaId).eq('disponible', true).in('numero_inmueble', invitar ? [lead.numero_inmueble] : numeros);
    if (invitar && !inmuebles?.length) return json({ error: 'Ese inmueble ya no está disponible.' }, 409);
    if (!invitar && (inmuebles || []).length !== numeros.length) return json({ error: 'Alguno de los inmuebles elegidos ya no está disponible. Actualiza la lista.' }, 409);
    const opciones = (invitar ? [] : numeros).map((n) => inmuebles!.find((i) => i.numero_inmueble === n)!).map((i) => ({ ...i, numero: i.numero_inmueble }));

    const { data: config } = await admin.from('agenda_configuracion')
      .select('correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_smtp_password_secret_id, correo_modo_pruebas, correo_pruebas_destino, imagen_correo_url, logo_url, color_principal, color_accion, contacto_empresa, correo_contacto, telefono, nombre_comercial, dominio_publico, plantilla_enlace_inmueble, consignar_url, empresa:agenda_empresas(slug)')
      .eq('empresa_id', empresaId).maybeSingle();

    const modoPruebas = config?.correo_modo_pruebas !== false;
    const destino = modoPruebas ? String(config?.correo_pruebas_destino || '').trim() : real;
    const wa = String((config?.contacto_empresa as Record<string, unknown> | null)?.whatsapp ?? '').replace(/\D/g, '');
    // El número pedido solo se nombra si el sistema lo identificó y de verdad no está disponible.
    const comun = { config, marca: marcaCorreo(config), nombre: lead.nombre, whatsapp: wa, modoPruebas, destinatarioReal: modoPruebas ? real : undefined };
    const { asunto, html } = invitar
      ? correoLead({ ...comun, inmueble: { ...inmuebles![0], numero: inmuebles![0].numero_inmueble } })
      : correoAlternativas({ ...comun, opciones, tokenBusqueda: lead.token_busqueda, numeroPedido: lead.estado === 'no_disponible' ? lead.numero_inmueble : null });
    if (b.enviar !== true) return json({ ok: true, asunto, html, destinatario: destino, modo_pruebas: modoPruebas });

    if (!config?.correo_smtp_host || !config?.correo_smtp_password_secret_id || !destino) return json({ error: 'El correo de la empresa no está configurado.' }, 409);
    const { data: pw, error: ePw } = await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: empresaId });
    if (ePw || !pw) throw new Error('No se pudo leer la contraseña de correo.');

    const transporte = () => crearTransporte({
      host: config.correo_smtp_host, port: config.correo_smtp_puerto || 587, secure: config.correo_smtp_seguridad === 'ssl',
      auth: { user: config.correo_smtp_usuario || config.correo_remitente_email, pass: pw as string },
    });
    const mensaje = { from: `${config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas'} <${config.correo_remitente_email}>`, to: destino, subject: modoPruebas ? `[PRUEBA] ${asunto}` : asunto, html };
    const registrar = (estado: 'enviado' | 'fallido', detalle: string | null) =>
      admin.from('agenda_correos_log').insert({ empresa_id: empresaId, cita_id: null, destinatario_tipo: 'cliente', destinatario_email: destino, asunto, estado, detalle_error: detalle, modo_pruebas: modoPruebas });

    if (invitar) {
      // Se reserva antes de mandar (dos clics no producen dos correos). En pruebas el lead queda como estaba.
      const sinMarca = { correo_enviado_en: null, estado: lead.estado };
      const { data: apartado } = await admin.from('agenda_leads').update({ correo_enviado_en: new Date().toISOString(), estado: 'enviado' })
        .eq('id', lead.id).is('correo_enviado_en', null).select('id');
      if (!apartado?.length) return json({ error: 'A esta persona ya se le envió el correo para agendar.' }, 409);
      try { await transporte().sendMail(mensaje); } catch (e) {
        await admin.from('agenda_leads').update(sinMarca).eq('id', lead.id);
        await registrar('fallido', e instanceof Error ? e.message : String(e));
        throw e;
      }
      await registrar('enviado', null);
      if (modoPruebas) await admin.from('agenda_leads').update(sinMarca).eq('id', lead.id);
      return json({ ok: true, enviado: true, asunto, destinatario: destino, modo_pruebas: modoPruebas });
    }

    const sinEnviar = { opciones_enviadas_en: null, opciones_inmuebles: null, atendido_en: lead.atendido_en, atendido_por: lead.atendido_por };
    // Se reserva el envío antes de mandar: dos clics seguidos no producen dos correos.
    const { data: reservado } = await admin.from('agenda_leads')
      .update({ opciones_enviadas_en: new Date().toISOString(), opciones_inmuebles: numeros, atendido_en: new Date().toISOString(), atendido_por: u.user.id })
      .eq('id', lead.id).is('opciones_enviadas_en', null).select('id');
    if (!reservado?.length) return json({ error: 'A esta persona ya se le enviaron opciones.' }, 409);

    try {
      await transporte().sendMail(mensaje);
    } catch (e) {
      await admin.from('agenda_leads').update(sinEnviar).eq('id', lead.id);
      await registrar('fallido', e instanceof Error ? e.message : String(e));
      throw e;
    }
    await registrar('enviado', null);
    // En pruebas el correo no le llegó al cliente: el lead queda como estaba para poder escribirle de verdad después.
    if (modoPruebas) await admin.from('agenda_leads').update(sinEnviar).eq('id', lead.id);
    return json({ ok: true, enviado: true, asunto, destinatario: destino, modo_pruebas: modoPruebas });
  } catch (_e) {
    if (empresaId) await registrarFallo(admin, { empresaId, modulo: 'leads', codigo: 'correo_opciones', operacion: 'enviar_opciones', nivel: 'error' });
    return json({ error: 'No se pudo completar el envío. Inténtalo de nuevo.' }, 500);
  }
});
