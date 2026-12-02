// Edge Function: avisar-codigo-captacion
// A PETICIÓN del propietario (nunca automática): le envía por correo el código de identificación del asesor que lo visitará en una CAPTACIÓN
// (tipo_cita = 'captacion'), con el nombre del asesor, la fecha y la hora. El asesor se lo dice al llegar; si coincide, el propietario sabe que es de la empresa.
// Requiere sesión (JWT) de un miembro activo de la empresa de la cita. El destinatario sale de la cita (cliente_email), nunca del cuerpo de la solicitud.
// Respeta correo_modo_pruebas. Deja constancia en agenda_codigos_consultas y agenda_correos_log.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { marcaCorreo } from '../_shared/marca-correo.ts';
import { botonesCorreo, correoBase, type BotonCorreo } from '../_shared/plantilla-correo.ts';
import { crearTransporte } from '../_shared/transporte-correo.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const fechaTexto = (f: string) => { const [a, m, d] = f.split('-').map(Number); return new Date(a, m - 1, d).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); };
const horaTexto = (h: string) => { const [H, M] = h.split(':').map(Number); return `${H % 12 === 0 ? 12 : H % 12}:${String(M).padStart(2, '0')} ${H >= 12 ? 'p. m.' : 'a. m.'}`; };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ ok: false, error: 'Cuerpo de la solicitud inválido.' }, 400); }
  const citaId = String(body.cita_id || '');
  if (!citaId) return json({ ok: false, error: 'Falta cita_id.' }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: usuarioData } = await admin.auth.getUser(jwt);
  const usuario = usuarioData?.user ?? null;
  if (!usuario) return json({ ok: false, error: 'Sesión no válida.' }, 401);

  const { data: cita } = await admin.from('agenda_citas')
    .select('id, empresa_id, asesor_id, fecha, hora_inicio, tipo_cita, estado, cliente_nombre, cliente_email, direccion_libre, ciudad_libre, codigo_asesor')
    .eq('id', citaId).maybeSingle();
  if (!cita) return json({ ok: false, error: 'Cita no encontrada.' }, 404);
  const { data: miembro } = await admin.from('agenda_miembros').select('usuario_id').eq('empresa_id', cita.empresa_id).eq('usuario_id', usuario.id).eq('activo', true).maybeSingle();
  if (!miembro) return json({ ok: false, error: 'No perteneces a esta empresa.' }, 403);
  if (cita.tipo_cita !== 'captacion' || cita.estado === 'cancelada' || !cita.codigo_asesor) {
    return json({ ok: true, enviado: false, motivo: 'Solo se envía el código de captaciones activas que ya tienen código.' });
  }

  const { data: config } = await admin.from('agenda_configuracion')
    .select('correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_modo_pruebas, correo_pruebas_destino, imagen_correo_url, logo_url, color_principal, color_accion, contacto_empresa, correo_contacto, telefono, nombre_comercial, dominio_publico, empresa:agenda_empresas(slug)')
    .eq('empresa_id', cita.empresa_id).maybeSingle();
  const modoPruebas = config?.correo_modo_pruebas !== false;
  const marca = marcaCorreo(config);

  const para = String(cita.cliente_email || '').trim();
  if (!/^\S+@\S+\.\S+$/.test(para)) return json({ ok: true, enviado: false, motivo: 'La captación no tiene un correo válido del propietario. Dale el código personalmente.' });
  if (!config?.correo_smtp_host || !config.correo_remitente_email) return json({ ok: true, enviado: false, motivo: 'El correo de la empresa no está configurado.' });
  const { data: password } = await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: cita.empresa_id });
  if (!password) return json({ ok: true, enviado: false, motivo: 'Falta guardar la contraseña SMTP.' });

  let quien = '';
  let celular = '';
  if (cita.asesor_id) {
    const { data: a } = await admin.from('agenda_asesores').select('nombre, celular').eq('id', cita.asesor_id).maybeSingle();
    quien = a?.nombre || '';
    celular = String(a?.celular || '').replace(/\D/g, '');
  }
  const celWa = celular.length === 10 && celular.startsWith('3') ? '57' + celular : celular;
  const botones: BotonCorreo[] = celWa.length >= 11 && quien
    ? [{ texto: `Escribir a ${quien} por WhatsApp`, url: `https://wa.me/${celWa}`, variante: 'whatsapp' as const }, { texto: `Llamar a ${quien}`, url: `tel:+${celWa}`, variante: 'llamar' as const }]
    : [];
  const lugar = [cita.direccion_libre, cita.ciudad_libre].filter(Boolean).join(', ');
  const saludo = cita.cliente_nombre ? ' ' + esc(String(cita.cliente_nombre).split(' ')[0]) : '';
  const hora = horaTexto(String(cita.hora_inicio).slice(0, 5));

  const asunto = `Tu código para reconocer a ${quien || 'tu asesor'} · ${fechaTexto(cita.fecha)}`;
  const cuerpo = `<p style="margin:0 0 12px">Hola${saludo}. Como lo pediste, aquí está el código de identificación de ${quien ? `<b>${esc(quien)}</b>` : 'tu asesor'}, quien te visitará el <b>${esc(fechaTexto(cita.fecha))}</b> a las <b>${esc(hora)}</b>${lugar ? ` en ${esc(lugar)}` : ''}.</p>
    <div style="margin:0 0 12px;padding:14px 16px;border-left:4px solid ${marca.accion};background:#f4f6f8;border-radius:4px"><p style="margin:0 0 8px;font-size:14px;line-height:1.55">Al llegar, te dirá este código:</p>
      <div style="margin:0 0 8px;padding:12px;border-radius:12px;background:#ffffff;text-align:center;font-size:36px;font-weight:700;letter-spacing:12px;padding-left:24px;color:${marca.principal}">${esc(cita.codigo_asesor)}</div>
      <p style="margin:0;font-size:14px;line-height:1.55">Si coincide, sabes que es de nuestro equipo. Si no lo dice o no coincide, escríbenos o llámanos antes de abrir. Es una ayuda para tu tranquilidad, no un requisito.</p></div>`;
  const html = correoBase(marca, {
    tema: 'llaves',
    titulo: 'Tu código para reconocer a tu asesor',
    preheader: `Tu asesor te dirá este código al llegar el ${fechaTexto(cita.fecha)}.`,
    etiqueta: 'Captación · Código de identificación del asesor',
    motivo: 'Te escribimos porque pediste el código de identificación de tu asesor. Este aviso solo se envía cuando lo solicitas.',
    cuerpo,
    botones,
    modoPruebas, destinatarioReal: para,
  });

  const remitente = config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas';
  const transporte = crearTransporte({ host: config.correo_smtp_host, port: config.correo_smtp_puerto || 587, secure: config.correo_smtp_seguridad === 'ssl', auth: { user: config.correo_smtp_usuario || config.correo_remitente_email, pass: password as string } });
  const destino = modoPruebas ? config.correo_pruebas_destino || para : para;
  let estado: 'enviado' | 'fallido' = 'enviado';
  let detalle: string | null = null;
  try {
    await transporte.sendMail({ from: `${remitente} <${config.correo_remitente_email}>`, to: destino, subject: asunto, html });
  } catch (e) { estado = 'fallido'; detalle = e instanceof Error ? e.message : String(e); }
  try {
    await admin.from('agenda_correos_log').insert({ empresa_id: cita.empresa_id, cita_id: cita.id, destinatario_tipo: 'propietario', destinatario_email: destino, asunto, estado, detalle_error: detalle, modo_pruebas: modoPruebas });
  } catch { /* sin registro no hay nada más que hacer */ }
  if (estado !== 'enviado') return json({ ok: true, enviado: false, motivo: 'Falló el envío del correo. Revisa la bitácora de correos.' });
  try {
    await admin.from('agenda_codigos_consultas').insert({ empresa_id: cita.empresa_id, cita_id: cita.id, usuario_id: usuario.id, accion: 'envio_codigo_cliente', detalle: 'A petición del propietario' });
  } catch { /* el registro es secundario: si SQL 084 aún no está aplicado, el correo ya salió */ }
  return json({ ok: true, enviado: true });
});
