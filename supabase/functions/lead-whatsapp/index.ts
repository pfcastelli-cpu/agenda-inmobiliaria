// Edge Function: lead-whatsapp (exige sesión: verify_jwt activo).
// Primer mensaje por el WhatsApp de la empresa a quien dejó un lead en un portal: solo plantillas aprobadas por Meta.
//   { lead_id, plantilla: { nombre, parametros } }
// En modo «pruebas» solo sale a los números de prueba. La conversación queda en la bandeja, a cargo de quien escribió.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { enviarPlantilla, soloDigitos } from '../_shared/whatsapp.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);
  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return json({ ok: false, error: 'Cuerpo inválido.' }, 400); }
  const leadId = String(body.lead_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(leadId)) return json({ ok: false, error: 'Falta el lead.' }, 400);

  const auth = req.headers.get('Authorization') || '';
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: u } = await admin.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
  const usuario = u?.user;
  if (!usuario) return json({ ok: false, error: 'Sesión no válida.' }, 401);

  // El lead se lee con la sesión de quien llama: la base decide si puede verlo.
  const yo = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } }, auth: { autoRefreshToken: false, persistSession: false } });
  const { data: lead } = await yo.from('agenda_leads').select('id, empresa_id, nombre, telefono, numero_inmueble').eq('id', leadId).maybeSingle();
  if (!lead) return json({ ok: false, error: 'Lead no encontrado.' }, 404);
  const { data: puede } = await yo.rpc('agenda_tiene_permiso', { p_empresa_id: lead.empresa_id, p_permiso: 'whatsapp.responder' });
  if (puede !== true) return json({ ok: false, error: 'No tienes permiso para escribir en WhatsApp.' }, 403);

  let telefono = soloDigitos(lead.telefono);
  if (telefono.length === 10 && telefono.startsWith('3')) telefono = '57' + telefono;
  if (telefono.length < 11 || telefono.length > 15) return json({ ok: false, error: 'El celular del lead no es válido.' }, 400);

  const { data: cfg } = await admin.from('agenda_whatsapp_config').select('phone_number_id, modo, plantillas, numeros_prueba, numeros_bloqueados').eq('empresa_id', lead.empresa_id).maybeSingle();
  if (!cfg?.phone_number_id) return json({ ok: false, error: 'Falta configurar el número de WhatsApp.' }, 400);
  if (cfg.modo !== 'nuevo' && cfg.modo !== 'pruebas') return json({ ok: false, error: 'El bot nuevo todavía no está encendido para enviar.' }, 400);
  if ((cfg.numeros_bloqueados || []).includes(telefono)) return json({ ok: false, error: 'Ese número está bloqueado.' }, 409);
  if (cfg.modo === 'pruebas' && !(cfg.numeros_prueba || []).includes(telefono)) {
    return json({ ok: false, error: 'WhatsApp está en modo de pruebas y ese celular no es un número de prueba. No se envió nada.' }, 409);
  }
  // deno-lint-ignore no-explicit-any
  const def: any = (Array.isArray(cfg.plantillas) ? cfg.plantillas : []).find((p: any) => p?.nombre && p.nombre === body.plantilla?.nombre);
  if (!def) return json({ ok: false, error: 'Esa plantilla no está registrada en los ajustes de WhatsApp.' }, 400);
  const params: string[] = Array.isArray(body.plantilla?.parametros) ? body.plantilla.parametros.map((x: unknown) => String(x).trim()) : [];

  const { data: asesor } = await admin.from('agenda_asesores').select('id, nombre').eq('empresa_id', lead.empresa_id).eq('usuario_id', usuario.id).eq('activo', true).limit(1).maybeSingle();
  const autorNombre = asesor?.nombre || usuario.email || 'Asesor';
  const ahora = new Date().toISOString();

  const buscar = () => admin.from('agenda_wa_conversaciones').select('*').eq('empresa_id', lead.empresa_id).eq('telefono', telefono).maybeSingle();
  let { data: conv } = await buscar();
  if (conv) {
    const { data: visible } = await yo.rpc('agenda_wa_puede_ver_conv', { p_conv: conv.id });
    if (visible !== true) return json({ ok: false, error: 'Esa persona ya tiene una conversación asignada a otra persona del equipo.' }, 403);
  } else {
    const { data, error } = await admin.from('agenda_wa_conversaciones').insert({
      empresa_id: lead.empresa_id, telefono, nombre: lead.nombre || null, es_prueba: (cfg.numeros_prueba || []).includes(telefono), inmueble_numero: lead.numero_inmueble || null, ultimo_en: ahora,
    }).select('*').single();
    conv = data || (await buscar()).data;
    if (!conv) return json({ ok: false, error: error?.message || 'No se pudo abrir la conversación.' }, 500);
  }

  const envio = await enviarPlantilla(cfg.phone_number_id, telefono, def.nombre, def.idioma || 'es_CO', params);
  const texto = String(def.texto || `Plantilla ${def.nombre}`).replace(/\{\{(\d+)\}\}/g, (_m: string, n: string) => params[Number(n) - 1] ?? '');
  await admin.from('agenda_wa_mensajes').insert({
    conversacion_id: conv.id, empresa_id: lead.empresa_id, wa_id: envio.wa_id || null, direccion: 'salida', origen: 'asesor', tipo: 'template',
    texto, estado_envio: envio.ok ? 'enviado' : 'fallido', error: envio.ok ? null : envio.error || 'No se pudo enviar', autor_id: usuario.id, autor_nombre: autorNombre,
  });
  if (!envio.ok) return json({ ok: false, error: envio.error || 'WhatsApp no aceptó el mensaje.' }, 502);
  // Según la plantilla: sigue la IA cuando respondan, o la atiende quien escribió (la IA queda en pausa; se reactiva desde la bandeja).
  const sigueIA = def.despues === 'ia';
  const cambios: Record<string, unknown> = { ultimo_texto: texto.slice(0, 200), ultimo_en: ahora, ia_activa: sigueIA, estado: sigueIA ? 'ia' : 'humano', motivo_pausa: sigueIA ? null : `Atiende ${autorNombre}`, pausada_en: sigueIA ? null : ahora };
  if (!sigueIA && !conv.asesor_id && asesor?.id) Object.assign(cambios, { asesor_id: asesor.id, asignada_en: ahora, asignada_por: usuario.id });
  await admin.from('agenda_wa_conversaciones').update(cambios).eq('id', conv.id);
  return json({ ok: true });
});
