// Edge Function: sedi-consultar   (lleva JWT: NO usar --no-verify-jwt). Requiere sql/150.
//   { empresa_id, accion: 'estado' }                                        → { ok, configurado }
//   { empresa_id, accion: 'guardar', datos: {servidor, ClientID, IntegracionID, SucursalID, Usuario} }  → { ok }
//   { empresa_id, accion: 'consultar', ruta: 'inmuebles'|'publicaciones', filtros?, pagina?, filas? }    → { ok, total, filas }
//   { empresa_id, accion: 'cruzar_portales' }  → { ok, sedi_inmuebles, agenda_inmuebles, distintos, faltanEnAgenda, soloEnAgenda, sinInmuebleEnAgenda }  (informe; no corrige nada)
// Quien llama: administrador o coordinador activo de la empresa ('guardar': solo administrador).
// Solo lectura en SEDI. Token nuevo en cada pedido. Devuelve únicamente columnas de la lista blanca (_shared/sedi.ts).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { compararPortales, consultarSedi, credencialesSedi, MAX_FILAS, RUTAS } from '../_shared/sedi.ts';
import { registrarFallo } from '../_shared/fallos.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    if (!GUID.test(String(b.empresa_id || ''))) return json({ error: 'Falta la empresa' }, 400);
    const { data: m } = await admin.from('agenda_miembros').select('rol').eq('empresa_id', b.empresa_id).eq('usuario_id', u.user.id).eq('activo', true).maybeSingle();
    if (!m || !['administrador', 'coordinador'].includes(m.rol)) return json({ error: 'Sin permiso' }, 403);
    empresaId = b.empresa_id;

    if (b.accion === 'guardar') {
      if (m.rol !== 'administrador') return json({ error: 'Solo un administrador puede guardar la conexión' }, 403);
      const d = b.datos || {};
      const ok = /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(d.servidor || '')) && [d.ClientID, d.IntegracionID, d.SucursalID].every((x) => GUID.test(String(x || ''))) && /^\S+@\S+$/.test(String(d.Usuario || ''));
      if (!ok) return json({ error: 'Datos de conexión incompletos o con formato inválido' }, 400);
      const { error } = await admin.rpc('agenda_guardar_credenciales_sedi', { p_empresa_id: empresaId, p_datos: { servidor: d.servidor, ClientID: d.ClientID, IntegracionID: d.IntegracionID, SucursalID: d.SucursalID, Usuario: d.Usuario } });
      if (error) throw error;
      return json({ ok: true });
    }

    const cred = await credencialesSedi(admin, empresaId);
    if (b.accion === 'estado') return json({ ok: true, configurado: !!cred });
    if (!cred) return json({ error: 'Falta guardar la conexión con SEDI' }, 409);

    if (b.accion === 'consultar') {
      if (!(String(b.ruta) in RUTAS)) return json({ error: 'Ruta no permitida' }, 400);
      const r = await consultarSedi(cred, String(b.ruta), (b.filtros && typeof b.filtros === 'object') ? b.filtros : {}, Number(b.pagina) || 1, Number(b.filas) || 50);
      if (!r.ok) {
        if (r.motivo === 'sin_permiso') return json({ error: 'SEDI no tiene habilitada esta ruta para la integración (Panel de integraciones > OTROS)' }, 403);
        throw new Error(`sedi_${r.motivo}_${r.http}`);
      }
      return json({ ok: true, total: r.total, filas: r.filas });
    }
    if (b.accion === 'cruzar_portales') {
      // Informe de solo lectura: códigos de portal de SEDI frente a los de la agenda.
      const publicaciones: Record<string, unknown>[] = [];
      let total: number | null = null;
      for (let pagina = 1; pagina <= 8; pagina++) {
        const r = await consultarSedi(cred, 'publicaciones', {}, pagina, MAX_FILAS);
        if (!r.ok) {
          if (r.motivo === 'sin_permiso') return json({ error: 'SEDI no tiene habilitada la ruta de publicaciones para la integración' }, 403);
          throw new Error(`sedi_${r.motivo}_${r.http}`);
        }
        total = r.total ?? total;
        publicaciones.push(...r.filas);
        if (r.filas.length < MAX_FILAS || (total !== null && publicaciones.length >= total)) break;
      }
      const { data: agenda, error } = await admin.from('agenda_inmuebles').select('numero_inmueble, codigo_fincaraiz, codigo_metrocuadrado, codigo_ciencuadras').eq('empresa_id', empresaId).limit(5000);
      if (error) throw error;
      return json({ ok: true, sedi_inmuebles: publicaciones.length, total_sedi: total, agenda_inmuebles: (agenda || []).length, ...compararPortales(publicaciones, agenda || []) });
    }
    return json({ error: 'Acción no válida' }, 400);
  } catch (_e) {
    if (empresaId) await registrarFallo(admin, { empresaId, modulo: 'sedi', codigo: 'consulta_sedi', operacion: 'sedi_consultar', nivel: 'error' });
    return json({ error: 'No se pudo consultar SEDI. Inténtalo de nuevo.' }, 502);
  }
});
