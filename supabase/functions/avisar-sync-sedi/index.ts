// Edge Function: avisar-sync-sedi   (SIN DESPLEGAR; lleva JWT para el botón, y acepta el secreto SYNC_SEDI_SECRETO para el cron)
// Avisa por correo al administrador que hay cosas por pasar a Sedi (cola de acciones y correos por anotar), para que abra Claude
// con la sesión de Sedi y las sincronice. Reemplaza el botón «Copiar instrucción para Claude»: la instrucción viaja dentro del correo.
//   { empresa_id, manual?: boolean }  - manual=true: lo pide un administrador/coordinador desde la pantalla; si no hay nada, lo dice y no envía.
//   Cron (sql/126): POST con cabecera x-secreto = SYNC_SEDI_SECRETO, una vez al día; no envía si no hay pendientes.
// Respeta correo_modo_pruebas (en pruebas va solo a correo_pruebas_destino). No incluye datos personales: solo cantidades.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { marcaCorreo } from '../_shared/marca-correo.ts';
import { correoBase } from '../_shared/plantilla-correo.ts';
import { crearTransporte } from '../_shared/transporte-correo.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SECRETO = Deno.env.get('SYNC_SEDI_SECRETO') || '';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-secreto', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const INSTRUCCION = 'Pasa a SEDI lo pendiente de «Casos → Sincronizar con Sedi»: las acciones de la lista y los correos por anotar. Abre cada contrato, agrega el texto como seguimiento con su fecha, comprueba que quedó escrito y luego márcalo como hecho en la plataforma. No envíes ningún correo desde SEDI.';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  let body: { empresa_id?: string; manual?: boolean } = {};
  try { body = await req.json(); } catch { /* sin cuerpo */ }
  const empresaId = String(body.empresa_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(empresaId)) return json({ ok: false, error: 'Falta la empresa.' }, 400);

  const porCron = !!SECRETO && req.headers.get('x-secreto') === SECRETO;
  if (!porCron) {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = await admin.auth.getUser(jwt);
    if (!u?.user) return json({ ok: false, error: 'No autorizado.' }, 401);
    const { data: m } = await admin.from('agenda_miembros').select('rol, activo').eq('empresa_id', empresaId).eq('usuario_id', u.user.id).maybeSingle();
    if (!m || !m.activo || !['administrador', 'coordinador'].includes(m.rol)) return json({ ok: false, error: 'No autorizado.' }, 403);
  }

  const { count: nCola } = await admin.from('agenda_sedi_cola').select('id', { count: 'exact', head: true }).eq('empresa_id', empresaId).in('estado', ['pendiente', 'error']);
  // Igual que la pantalla: solo temas que importan, de los últimos 30 días, y un pendiente por inmueble y tema.
  const grupos = new Set<string>();
  const desde = new Date(Date.now() - 30 * 86400000).toISOString();
  for (let i = 0; i < 10000; i += 1000) {
    const { data } = await admin.from('agenda_inmueble_correos').select('inmueble_cod, categoria').eq('empresa_id', empresaId).eq('estado', 'activo').eq('sedi_estado', 'pendiente').not('inmueble_cod', 'is', null)
      .in('categoria', ['TERMINACION', 'ENTREGA', 'REPARACION', 'PQR', 'ASAMBLEA']).gte('fecha', desde).order('id').range(i, i + 999);
    (data || []).forEach((x) => grupos.add(`${x.inmueble_cod}|${x.categoria}`));
    if (!data || data.length < 1000) break;
  }
  const nCorreos = grupos.size;
  const total = (nCola ?? 0) + (nCorreos ?? 0);
  if (total === 0) return json({ ok: true, enviado: false, pendientes: 0, motivo: 'No hay nada pendiente con Sedi.' });

  const { data: config } = await admin.from('agenda_configuracion').select('*').eq('empresa_id', empresaId).maybeSingle();
  const { data: password } = config?.correo_smtp_host ? await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: empresaId }) : { data: null };
  if (!config?.correo_smtp_host || !config.correo_remitente_email || !password) return json({ ok: true, enviado: false, pendientes: total, motivo: 'El correo de la empresa no está configurado.' });
  const modoPruebas = config.correo_modo_pruebas !== false;

  // Destinatarios: en pruebas solo la dirección de pruebas; si no, los administradores activos de la empresa.
  let destinos: string[] = [];
  if (modoPruebas) destinos = config.correo_pruebas_destino ? [String(config.correo_pruebas_destino)] : [];
  else {
    const { data: ms } = await admin.from('agenda_miembros').select('usuario_id').eq('empresa_id', empresaId).eq('rol', 'administrador').eq('activo', true);
    for (const x of ms || []) { const { data: us } = await admin.auth.admin.getUserById(x.usuario_id); if (us?.user?.email) destinos.push(us.user.email); }
  }
  if (!destinos.length) return json({ ok: true, enviado: false, pendientes: total, motivo: 'No hay a quién avisar.' });

  const marca = marcaCorreo(config);
  const cuerpo = `<p style="margin:0 0 12px">Hay <strong>${total}</strong> cosa${total === 1 ? '' : 's'} por pasar a Sedi: ${nCola ?? 0} acción${(nCola ?? 0) === 1 ? '' : 'es'} de la lista y ${nCorreos} asunto${nCorreos === 1 ? '' : 's'} de correo por anotar.</p>
    <p style="margin:0 0 8px">Para sincronizar, abra Claude con la sesión de Sedi abierta y pegue esto:</p>
    <div style="background:#F2F5F9;border-radius:8px;padding:12px;font-size:14px">${esc(INSTRUCCION)}</div>`;
  const html = correoBase(marca, {
    titulo: 'Hay cosas por sincronizar con Sedi', cuerpo, tema: 'informe', modoPruebas, destinatarioReal: modoPruebas ? 'administradores' : '',
    botones: [{ texto: 'Abrir Casos → Sincronizar con Sedi', url: 'https://citas.patrimonios.co/', variante: 'principal' }],
  });
  const transporte = crearTransporte({
    host: config.correo_smtp_host, port: config.correo_smtp_puerto || 587, secure: config.correo_smtp_seguridad === 'ssl',
    auth: { user: config.correo_smtp_usuario || config.correo_remitente_email, pass: password as string },
  });
  await transporte.sendMail({
    from: `"${config.correo_remitente_nombre || 'Agenda de citas'}" <${config.correo_remitente_email}>`,
    to: destinos.join(','), subject: `${modoPruebas ? '[PRUEBA] ' : ''}Sedi: ${total} pendiente${total === 1 ? '' : 's'} por sincronizar`, html,
  });
  return json({ ok: true, enviado: true, pendientes: total, pruebas: modoPruebas });
});
