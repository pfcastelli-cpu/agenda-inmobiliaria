// Edge Function: avisar-cambio-publicacion
// Cuando un cambio pedido por el propietario ya quedó en SEDI Y todos los portales están verificados (estado «verificada»),
// le escribe al propietario con los enlaces reales de cada anuncio y pasa la solicitud a «notificada».
// La llama la agenda con la sesión de quien la pulsa (lleva JWT): debe ser administrador o coordinador activo de la empresa.
// Respeta el modo de pruebas (el correo va a correo_pruebas_destino), registra en agenda_correos_log y NO promete nada que
// no esté verificado: solo muestra botones de portales en estado «verificado».
// NO DESPLEGADA (borrador local, 18-dic-2026). Con JWT (no usar --no-verify-jwt).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { enlaceInmueble, marcaCorreo } from '../_shared/marca-correo.ts';
import { correoBase, filaCorreo } from '../_shared/plantilla-correo.ts';
import { crearTransporte } from '../_shared/transporte-correo.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
const esc = (v: string | null | undefined) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const NOMBRE_PORTAL: Record<string, string> = { patrimonios: 'Patrimonios', fincaraiz: 'Finca Raíz', metrocuadrado: 'Metrocuadrado', ciencuadras: 'Ciencuadras', mercadolibre: 'Mercado Libre' };
const QUE_SE_HIZO: Record<string, string> = {
  descripcion: 'actualizamos la descripción de tu inmueble',
  caracteristicas: 'actualizamos las características de tu inmueble',
  precio: 'actualizamos el precio de tu inmueble',
  fotos: 'actualizamos las fotos de tu inmueble',
  estado_publicacion: 'actualizamos el estado de la publicación de tu inmueble',
  otro: 'atendimos tu solicitud sobre tu inmueble',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ ok: false, error: 'Cuerpo de la solicitud inválido.' }, 400); }
  const jwt = (req.headers.get('Authorization') || '').replace('Bearer ', '').trim();
  if (!jwt) return json({ ok: false, error: 'Falta autenticación.' }, 401);
  const cambioId = String(body.cambio_id || '');
  if (!cambioId) return json({ ok: false, error: 'Falta la solicitud.' }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: quien, error: errorQuien } = await admin.auth.getUser(jwt);
  if (errorQuien || !quien?.user) return json({ ok: false, error: 'Tu sesión no es válida. Vuelve a iniciar sesión.' }, 401);

  const { data: cambio } = await admin
    .from('agenda_cambios_publicacion')
    .select('id, empresa_id, numero_inmueble, tipo_cambio, estado, notificar_a, propietario_avisado_en')
    .eq('id', cambioId)
    .maybeSingle();
  if (!cambio) return json({ ok: false, error: 'Esa solicitud no existe.' }, 404);

  // Solo administrador o coordinador activo de la empresa de la solicitud.
  const { data: miembro } = await admin
    .from('agenda_miembros').select('activo, rol')
    .eq('empresa_id', cambio.empresa_id).eq('usuario_id', quien.user.id).maybeSingle();
  if (!miembro?.activo || !['administrador', 'coordinador'].includes(String(miembro.rol))) {
    return json({ ok: false, error: 'No tienes permiso para avisar a propietarios.' }, 403);
  }

  if (cambio.estado === 'notificada' || cambio.propietario_avisado_en) return json({ ok: true, ya_avisado: true });
  if (cambio.estado !== 'verificada') return json({ ok: false, error: 'Todavía no se puede avisar: los portales no están verificados.' }, 400);
  const correoReal = String(cambio.notificar_a || '').trim().toLowerCase();
  if (!correoReal) return json({ ok: false, error: 'Esta solicitud no trae el correo del propietario.' }, 400);

  const { data: portales } = await admin
    .from('agenda_cambios_publicacion_portales').select('portal, url, estado').eq('cambio_id', cambio.id);
  const sinVerificar = (portales || []).filter((p) => !['verificado', 'no_aplica'].includes(p.estado));
  if (!portales?.length || sinVerificar.length) {
    return json({ ok: false, error: 'Hay portales sin verificar; no se le avisa al propietario todavía.' }, 400);
  }

  const { data: config } = await admin
    .from('agenda_configuracion')
    .select('nombre_comercial, correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_modo_pruebas, correo_pruebas_destino, imagen_correo_url, logo_url, color_principal, color_accion, contacto_empresa, correo_contacto, telefono, dominio_publico, plantilla_enlace_inmueble, empresa:agenda_empresas(slug)')
    .eq('empresa_id', cambio.empresa_id).maybeSingle();
  if (!config?.correo_smtp_host || !config.correo_remitente_email) {
    return json({ ok: false, error: 'El correo de la empresa no está configurado (Administración → Correo).' }, 400);
  }
  const { data: password } = await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: cambio.empresa_id });
  if (!password) return json({ ok: false, error: 'Falta guardar la contraseña SMTP del correo de la empresa.' }, 400);

  const marca = marcaCorreo(config);
  const modoPruebas = config.correo_modo_pruebas !== false;
  const destino = modoPruebas ? config.correo_pruebas_destino || correoReal : correoReal;
  const remitente = config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas';
  const queSeHizo = QUE_SE_HIZO[cambio.tipo_cambio] || QUE_SE_HIZO.otro;
  const asunto = `Ya actualizamos tu inmueble ${cambio.numero_inmueble}`;

  // Botones: solo portales verificados con enlace seguro. El de Patrimonios usa el enlace público de la empresa.
  const botones = (portales || [])
    .filter((p) => p.estado === 'verificado')
    .map((p) => ({
      texto: `Ver en ${NOMBRE_PORTAL[p.portal] || p.portal}`,
      url: p.portal === 'patrimonios' && !p.url ? enlaceInmueble(config, cambio.numero_inmueble) : String(p.url || ''),
      variante: 'principal' as const,
    }))
    .filter((b) => /^https:\/\//i.test(b.url));
  const noAplican = (portales || []).filter((p) => p.estado === 'no_aplica').map((p) => NOMBRE_PORTAL[p.portal] || p.portal);

  const html = correoBase(marca, {
    titulo: 'Tu inmueble ya está actualizado',
    tema: 'cambio',
    preheader: `Ya ${queSeHizo}.`,
    etiqueta: `Aviso al propietario · Inmueble ${cambio.numero_inmueble}`,
    cuerpo:
      `<p style="margin:0">Hola, ya ${esc(queSeHizo)} y comprobamos que los anuncios reflejan el cambio.</p>` +
      `<table style="width:100%;border-collapse:collapse;margin-top:18px">${filaCorreo(marca, 'Inmueble', `Nº ${cambio.numero_inmueble}`)}${
        noAplican.length ? filaCorreo(marca, 'Sin actualizar aún', noAplican.join(', ')) : ''}</table>` +
      (botones.length ? '<p style="margin:18px 0 0">Puedes ver tu inmueble publicado aquí:</p>' : ''),
    botones,
    despues: '<p style="margin:0;font-size:13px;color:#63707a">Si algo no quedó como esperabas, responde este correo y lo revisamos contigo.</p>',
    modoPruebas,
    destinatarioReal: correoReal,
    motivo: 'Te escribimos porque pediste un cambio en tu inmueble.',
  });

  const registrar = (estado: 'enviado' | 'fallido', detalle: string | null) =>
    admin.from('agenda_correos_log').insert({
      empresa_id: cambio.empresa_id, cita_id: null, destinatario_tipo: 'propietario', destinatario_email: destino,
      asunto, estado, detalle_error: detalle, modo_pruebas: modoPruebas,
    });

  try {
    const transporte = crearTransporte({
      host: config.correo_smtp_host,
      port: config.correo_smtp_puerto || 587,
      secure: config.correo_smtp_seguridad === 'ssl',
      auth: { user: config.correo_smtp_usuario || config.correo_remitente_email, pass: password as string },
    });
    await transporte.sendMail({ from: `${remitente} <${config.correo_remitente_email}>`, to: destino, subject: asunto, html });
  } catch (e) {
    const detalle = e instanceof Error ? e.message : String(e);
    try { await registrar('fallido', detalle); } catch { /* sin más */ }
    return json({ ok: false, error: 'Falló el envío del correo: ' + detalle }, 502);
  }
  try { await registrar('enviado', 'cambio-publicacion:' + cambio.id); } catch { /* el correo ya salió */ }

  // Marca «notificada» (la base vuelve a comprobar que no queden portales sin verificar).
  const { error: errorEstado } = await admin.rpc('agenda_cambio_avanzar', { p_id: cambio.id, p_estado: 'notificada', p_detalle: modoPruebas ? 'aviso en modo de pruebas' : 'aviso enviado' });
  if (errorEstado) return json({ ok: true, modo_pruebas: modoPruebas, advertencia: 'El correo salió, pero no se pudo marcar la solicitud como avisada: ' + errorEstado.message });
  return json({ ok: true, modo_pruebas: modoPruebas });
});
