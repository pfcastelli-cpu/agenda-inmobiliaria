// Edge Function: enviar-comunicacion-caso   (SIN DESPLEGAR; lleva JWT: NO usar --no-verify-jwt)
// Envía la carta de un caso (terminación, etc.) al arrendatario o al propietario y guarda la copia en agenda_casos_comunicaciones.
//   { caso_id, plantilla, destinatario: 'arrendatario'|'propietario', modo: 'prueba'|'real', asunto, cuerpo_html, ligada_a? }
// Quién llama: JWT de un administrador o coordinador activo de la empresa del caso (agenda_miembros).
// El correo del cliente NUNCA viaja por el navegador: se busca aquí por el N° de inmueble del caso (datos.n_inmueble):
//   · arrendatario → agenda_arrendatarios.email (uno por inmueble)
//   · propietario  → agenda_propietarios: el «principal»; si no hay, todos los que tengan correo. Solo quienes tengan autorizacion_datos = true.
// modo 'prueba': el correo va SOLO al correo del usuario que lo pide (con aviso de prueba) y queda como estado 'prueba'.
// modo 'real': si correo_modo_pruebas está activo (hoy lo está), va a correo_pruebas_destino y queda como 'prueba'; si no, va al cliente y queda 'enviada'.
// En la copia guardada el saludo es genérico (sin nombres); el nombre real solo se pone en el correo que sale.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { crearTransporte } from '../_shared/transporte-correo.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const PLANTILLAS = ['entrega_a_tiempo', 'renovado_820', 'aviso_propietario', 'informe_mantenimiento', 'encuesta_mantenimiento', 'otra'];
const correoValido = (c: unknown) => (typeof c === 'string' && /^\S+@\S+\.\S+$/.test(c.trim()) ? c.trim() : '');
const mascara = (c: string) => { const [u, d] = c.split('@'); return `${u.slice(0, 1)}***@${d}`; };
const primerNombre = (n: unknown) => String(n || '').trim().split(/\s+/)[0].replace(/[<>&"]/g, '');
const titulo = (n: string) => n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  // deno-lint-ignore no-explicit-any
  let b: any = {};
  try { b = await req.json(); } catch { /* vacío */ }
  const modo = b.modo === 'real' ? 'real' : 'prueba';
  const dest = b.destinatario === 'propietario' ? 'propietario' : b.destinatario === 'arrendatario' ? 'arrendatario' : '';
  const asunto = String(b.asunto || '').trim();
  const html = String(b.cuerpo_html || '');
  if (!/^[0-9a-f-]{36}$/i.test(String(b.caso_id || '')) || !PLANTILLAS.includes(b.plantilla) || !dest) return json({ ok: false, error: 'Faltan datos de la carta.' }, 400);
  if (asunto.length < 3 || asunto.length > 200 || html.length < 50 || html.length > 200000) return json({ ok: false, error: 'El asunto o el texto no son válidos.' }, 400);
  if (/<script|javascript:/i.test(html)) return json({ ok: false, error: 'El texto contiene elementos no permitidos.' }, 400);
  if (/\[[^\]\n]{1,30}\]/.test(html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))) return json({ ok: false, error: 'La carta tiene datos sin completar entre corchetes.' }, 400);

  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = await admin.auth.getUser(jwt);
  if (!u?.user) return json({ ok: false, error: 'No autorizado.' }, 401);
  const { data: caso } = await admin.from('agenda_casos').select('id, empresa_id, tipo, datos').eq('id', b.caso_id).maybeSingle();
  if (!caso) return json({ ok: false, error: 'No se encontró el caso.' }, 404);
  const { data: m } = await admin.from('agenda_miembros').select('rol, activo').eq('empresa_id', caso.empresa_id).eq('usuario_id', u.user.id).maybeSingle();
  if (!m || !m.activo || !['administrador', 'coordinador'].includes(m.rol)) return json({ ok: false, error: 'No autorizado.' }, 403);

  // Evita enviar dos veces la misma carta: un reenvío debe venir ligado a la anterior (recordatorio).
  if (modo === 'real' && !b.ligada_a && b.plantilla !== 'otra') { // 'otra' = respuesta libre: un caso puede tener varias
    const { data: ya } = await admin.from('agenda_casos_comunicaciones').select('id').eq('caso_id', caso.id).eq('plantilla', b.plantilla).eq('destinatario', dest).eq('estado', 'enviada').is('ligada_a', null).limit(1);
    if (ya?.length) return json({ ok: false, error: 'Esta carta ya se envió. Para insistir, envíela como recordatorio.' }, 409);
  }

  const { data: config } = await admin.from('agenda_configuracion').select('*').eq('empresa_id', caso.empresa_id).maybeSingle();
  const { data: password } = config?.correo_smtp_host ? await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: caso.empresa_id }) : { data: null };
  if (!config?.correo_smtp_host || !config.correo_remitente_email || !password) return json({ ok: false, error: 'El correo de la empresa no está configurado.' }, 400);
  const modoPruebas = config.correo_modo_pruebas !== false;

  // 1) ¿A quién le correspondería? (se resuelve en el servidor)
  const n = Number(caso.datos?.n_inmueble);
  let reales: { correo: string; nombre: string }[] = [];
  let motivoSin = 'No hay un correo registrado para este inmueble.';
  if (Number.isFinite(n)) {
    if (dest === 'arrendatario') {
      const { data: a } = await admin.from('agenda_arrendatarios').select('nombre, email').eq('empresa_id', caso.empresa_id).eq('numero_inmueble', n);
      reales = (a || []).map((x) => ({ correo: correoValido(x.email), nombre: primerNombre(x.nombre) })).filter((x) => x.correo);
    } else {
      const { data: p } = await admin.from('agenda_propietarios').select('nombre, email, principal, autorizacion_datos').eq('empresa_id', caso.empresa_id).eq('numero_inmueble', n);
      const conCorreo = (p || []).filter((x) => correoValido(x.email));
      const autorizados = conCorreo.filter((x) => x.autorizacion_datos === true);
      if (conCorreo.length && !autorizados.length) motivoSin = 'El propietario no autorizó el tratamiento de sus datos; no se le envía el correo.';
      const principales = autorizados.filter((x) => x.principal);
      reales = (principales.length ? principales : autorizados).map((x) => ({ correo: correoValido(x.email), nombre: primerNombre(x.nombre) }));
    }
  }
  if (!reales.length) return json({ ok: false, error: motivoSin, codigo: 'sin_destinatario' }, 422);

  // 2) ¿A quién se le manda de verdad?
  const aPrueba = modo === 'prueba' || modoPruebas;
  let para: string[];
  if (modo === 'prueba') para = [u.user.email || ''];
  else if (modoPruebas) para = [correoValido(config.correo_pruebas_destino)];
  else para = reales.map((x) => x.correo);
  para = para.filter(Boolean);
  if (!para.length) return json({ ok: false, error: 'No hay dirección de pruebas configurada.' }, 400);

  const nombre = titulo(reales[0].nombre || '');
  const saludoGenerico = dest === 'propietario' ? 'Estimado(a) propietario(a)' : 'Estimado(a) arrendatario(a)';
  const aviso = aPrueba ? `<div style="background:#FFF4DF;color:#5c3a00;padding:10px 14px;font:14px Arial,sans-serif;text-align:center">MODO DE PRUEBAS · Esta carta ${modo === 'prueba' ? 'es una prueba para usted' : 'habría ido a ' + (dest === 'propietario' ? 'el propietario' : 'el arrendatario')}; no llegó al cliente.</div>` : '';
  let salida = html;
  if (!aPrueba && nombre) salida = salida.replace(saludoGenerico, `Estimado(a) ${nombre}`);
  salida = salida.replace(/<body([^>]*)>/i, (t) => t + aviso);

  const transporte = crearTransporte({
    host: config.correo_smtp_host, port: config.correo_smtp_puerto || 587, secure: config.correo_smtp_seguridad === 'ssl',
    auth: { user: config.correo_smtp_usuario || config.correo_remitente_email, pass: password as string },
  });
  try {
    await transporte.sendMail({
      from: `"${config.correo_remitente_nombre || 'Agenda de citas'}" <${config.correo_remitente_email}>`,
      to: para.join(','), subject: (aPrueba ? '[PRUEBA] ' : '') + asunto, html: salida,
    });
  } catch (e) {
    return json({ ok: false, error: 'El servidor de correo no aceptó el mensaje: ' + String((e as Error).message || e).slice(0, 120) }, 502);
  }

  // 3) Registro: copia con saludo genérico y correo enmascarado.
  const ahora = new Date().toISOString();
  const { error: eIns } = await admin.from('agenda_casos_comunicaciones').insert({
    caso_id: caso.id, empresa_id: caso.empresa_id, plantilla: b.plantilla, destinatario: dest, estado: aPrueba ? 'prueba' : 'enviada',
    asunto, cuerpo_html: html, creada_por: u.user.id, aprobada_por: u.user.id, aprobada_en: ahora, enviada_por: u.user.id, enviada_en: ahora,
    correo_mascara: mascara(modo === 'prueba' ? para[0] : reales[0].correo), ligada_a: /^[0-9a-f-]{36}$/i.test(String(b.ligada_a || '')) ? b.ligada_a : null,
  });
  if (eIns) return json({ ok: true, enviado: true, pruebas: aPrueba, aviso: 'El correo salió pero no se pudo guardar en el historial: ' + eIns.message });
  return json({ ok: true, enviado: true, pruebas: aPrueba, a: modo === 'prueba' ? 'su correo' : modoPruebas ? 'la dirección de pruebas' : dest });
});
