// Edge Function: avisar-cambio-publicacion
// Le escribe al propietario cuando un cambio pedido por él ya quedó en SEDI Y publicado/verificado en los portales
// (estado «verificada»), con un botón por cada anuncio verificado, y pasa la solicitud a «notificada».
// Dos formas de llamarla:
//   1) AUTOMÁTICA: un cron de la base la llama cada pocos minutos con el secreto x-cron-secreto (el mismo de las otras
//      funciones programadas) y avisa sola a todas las solicitudes «verificada» que aún no se avisaron.
//   2) MANUAL: la pantalla, con la sesión de un administrador/coordinador (JWT), para reenviar o adelantar un aviso.
// Respeta el modo de pruebas (el correo va a correo_pruebas_destino), registra en agenda_correos_log y NO promete nada que
// no esté verificado: exige al menos un portal verificado y solo muestra botones de portales verificados.
// Se despliega con --no-verify-jwt (la autenticación la hace esta función: secreto o JWT).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { enlaceInmueble, marcaCorreo } from '../_shared/marca-correo.ts';
import { correoBase, filaCorreo } from '../_shared/plantilla-correo.ts';
import { crearTransporte } from '../_shared/transporte-correo.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CRON_SECRETO = Deno.env.get('CRON_ENCUESTAS_SECRETO') ?? '';
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secreto',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
const esc = (v: string | null | undefined) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// Comparación de tiempo constante para el secreto.
function secretoValido(recibido: string | null): boolean {
  if (!recibido || !CRON_SECRETO || recibido.length !== CRON_SECRETO.length) return false;
  let d = 0;
  for (let i = 0; i < recibido.length; i++) d |= recibido.charCodeAt(i) ^ CRON_SECRETO.charCodeAt(i);
  return d === 0;
}

const NOMBRE_PORTAL: Record<string, string> = { patrimonios: 'Patrimonios', fincaraiz: 'Finca Raíz', metrocuadrado: 'Metrocuadrado', ciencuadras: 'Ciencuadras', mercadolibre: 'Mercado Libre' };
const QUE_SE_HIZO: Record<string, string> = {
  descripcion: 'actualizamos la descripción de tu inmueble',
  caracteristicas: 'actualizamos las características de tu inmueble',
  precio: 'actualizamos el precio de tu inmueble',
  fotos: 'actualizamos las fotos de tu inmueble',
  estado_publicacion: 'actualizamos el estado de la publicación de tu inmueble',
  otro: 'atendimos tu solicitud sobre tu inmueble',
};

type Resultado = { ok: boolean; error?: string; status?: number; ya_avisado?: boolean; modo_pruebas?: boolean; advertencia?: string };
const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

async function avisar(cambioId: string): Promise<Resultado> {
  const { data: cambio } = await admin
    .from('agenda_cambios_publicacion')
    .select('id, empresa_id, numero_inmueble, tipo_cambio, estado, notificar_a, propietario_avisado_en')
    .eq('id', cambioId).maybeSingle();
  if (!cambio) return { ok: false, error: 'Esa solicitud no existe.', status: 404 };
  if (cambio.estado === 'notificada' || cambio.propietario_avisado_en) return { ok: true, ya_avisado: true };
  if (cambio.estado !== 'verificada') return { ok: false, error: 'Todavía no se puede avisar: los portales no están verificados.', status: 400 };
  const correoReal = String(cambio.notificar_a || '').trim().toLowerCase();
  if (!correoReal) return { ok: false, error: 'Esta solicitud no trae el correo del propietario.', status: 400 };

  const { data: portales } = await admin
    .from('agenda_cambios_publicacion_portales').select('portal, url, estado').eq('cambio_id', cambio.id);
  const sinVerificar = (portales || []).filter((p) => !['verificado', 'no_aplica'].includes(p.estado));
  const verificados = (portales || []).filter((p) => p.estado === 'verificado');
  // Sin al menos un anuncio verificado no hay nada que mostrarle al propietario: no se le escribe.
  if (!verificados.length || sinVerificar.length) {
    return { ok: false, error: 'No hay anuncios verificados (o quedan portales sin verificar); no se le avisa al propietario todavía.', status: 400 };
  }

  const { data: config } = await admin
    .from('agenda_configuracion')
    .select('nombre_comercial, correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_modo_pruebas, correo_pruebas_destino, imagen_correo_url, logo_url, color_principal, color_accion, contacto_empresa, correo_contacto, telefono, dominio_publico, plantilla_enlace_inmueble, empresa:agenda_empresas(slug)')
    .eq('empresa_id', cambio.empresa_id).maybeSingle();
  if (!config?.correo_smtp_host || !config.correo_remitente_email) {
    return { ok: false, error: 'El correo de la empresa no está configurado (Administración → Correo).', status: 400 };
  }
  const { data: password } = await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: cambio.empresa_id });
  if (!password) return { ok: false, error: 'Falta guardar la contraseña SMTP del correo de la empresa.', status: 400 };

  const marca = marcaCorreo(config);
  const modoPruebas = config.correo_modo_pruebas !== false;
  const destino = modoPruebas ? config.correo_pruebas_destino || correoReal : correoReal;
  const remitente = config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas';
  const queSeHizo = QUE_SE_HIZO[cambio.tipo_cambio] || QUE_SE_HIZO.otro;
  const asunto = `Tu inmueble ${cambio.numero_inmueble} ya está actualizado en los portales`;

  // Un botón por cada anuncio verificado con enlace seguro. Patrimonios usa el enlace público de la empresa si no hay otro.
  const botones = verificados
    .map((p) => ({
      texto: `Ver en ${NOMBRE_PORTAL[p.portal] || p.portal}`,
      url: p.portal === 'patrimonios' && !p.url ? enlaceInmueble(config, cambio.numero_inmueble) : String(p.url || ''),
      variante: 'principal' as const,
    }))
    .filter((b) => /^https:\/\//i.test(b.url));
  const nombres = verificados.map((p) => NOMBRE_PORTAL[p.portal] || p.portal).join(', ');

  const html = correoBase(marca, {
    titulo: 'Tu inmueble ya está actualizado',
    tema: 'cambio',
    preheader: `Ya ${queSeHizo} y quedó publicado.`,
    etiqueta: `Aviso al propietario · Inmueble ${cambio.numero_inmueble}`,
    cuerpo:
      `<p style="margin:0">Hola, ya ${esc(queSeHizo)} y comprobamos que el cambio quedó publicado.</p>` +
      `<table style="width:100%;border-collapse:collapse;margin-top:18px">${filaCorreo(marca, 'Inmueble', `Nº ${cambio.numero_inmueble}`)}${filaCorreo(marca, 'Publicado en', nombres)}</table>` +
      (botones.length ? '<p style="margin:20px 0 0;font-weight:700">👇 Toca un botón para ver tu inmueble publicado:</p>' : ''),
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
    return { ok: false, error: 'Falló el envío del correo: ' + detalle, status: 502 };
  }
  try { await registrar('enviado', 'cambio-publicacion:' + cambio.id); } catch { /* el correo ya salió */ }

  // Marca «notificada» (la base vuelve a comprobar que no queden portales sin verificar).
  const { error: errorEstado } = await admin.rpc('agenda_cambio_avanzar', { p_id: cambio.id, p_estado: 'notificada', p_detalle: modoPruebas ? 'aviso en modo de pruebas' : 'aviso enviado' });
  if (errorEstado) return { ok: true, modo_pruebas: modoPruebas, advertencia: 'El correo salió, pero no se pudo marcar la solicitud como avisada: ' + errorEstado.message };
  return { ok: true, modo_pruebas: modoPruebas };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);

  // 1) AUTOMÁTICO: cron con secreto. Avisa a todas las solicitudes «verificada» que aún no se avisaron (máx. 10 por vuelta).
  if (secretoValido(req.headers.get('x-cron-secreto'))) {
    const { data: pendientes } = await admin
      .from('agenda_cambios_publicacion').select('id, empresa_id')
      .eq('estado', 'verificada').is('propietario_avisado_en', null).not('notificar_a', 'is', null)
      .order('actualizado_en', { ascending: true }).limit(10);
    const resultados: Record<string, unknown>[] = [];
    for (const c of pendientes || []) {
      const r = await avisar(c.id);
      resultados.push({ id: c.id, ok: r.ok, error: r.error ?? null });
      // Un fallo no se reintenta en bucle: queda anotado en el historial y se reintenta en la próxima vuelta del cron.
      if (!r.ok) await admin.from('agenda_cambios_publicacion_eventos').insert({ cambio_id: c.id, empresa_id: c.empresa_id, evento: 'aviso_fallido', detalle: String(r.error || '').slice(0, 300) });
    }
    return json({ ok: true, automatico: true, procesadas: resultados.length, resultados });
  }

  // 2) MANUAL: sesión de administrador/coordinador.
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ ok: false, error: 'Cuerpo de la solicitud inválido.' }, 400); }
  const jwt = (req.headers.get('Authorization') || '').replace('Bearer ', '').trim();
  if (!jwt) return json({ ok: false, error: 'Falta autenticación.' }, 401);
  const cambioId = String(body.cambio_id || '');
  if (!cambioId) return json({ ok: false, error: 'Falta la solicitud.' }, 400);

  const { data: quien, error: errorQuien } = await admin.auth.getUser(jwt);
  if (errorQuien || !quien?.user) return json({ ok: false, error: 'Tu sesión no es válida. Vuelve a iniciar sesión.' }, 401);
  const { data: previo } = await admin.from('agenda_cambios_publicacion').select('empresa_id').eq('id', cambioId).maybeSingle();
  if (!previo) return json({ ok: false, error: 'Esa solicitud no existe.' }, 404);
  const { data: miembro } = await admin
    .from('agenda_miembros').select('activo, rol')
    .eq('empresa_id', previo.empresa_id).eq('usuario_id', quien.user.id).maybeSingle();
  if (!miembro?.activo || !['administrador', 'coordinador'].includes(String(miembro.rol))) {
    return json({ ok: false, error: 'No tienes permiso para avisar a propietarios.' }, 403);
  }
  const r = await avisar(cambioId);
  const { status, ...cuerpo } = r;
  return json(cuerpo, r.ok ? 200 : status || 400);
});
