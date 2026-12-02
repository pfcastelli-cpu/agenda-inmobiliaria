// Edge Function: verificar-anuncios   (lleva JWT: NO usar --no-verify-jwt)
// Entra a los anuncios que están trayendo problemas y anota si siguen publicados. Requiere sql/133.
//   { empresa_id, forzar?: boolean, enlaces?: string[] }
//   → { ok, anuncios: [{ portal, codigo, lead_id, estado, revisado_en }], enlaces: [{ url, estado }], pendientes }
// Quien llama: administrador o coordinador activo de la empresa. Solo visita los tres portales (ver _shared/anuncios.ts).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { portalDe, revisarAnuncio } from '../_shared/anuncios.ts';
import { registrarFallo } from '../_shared/fallos.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const ESTADOS = ['sin_inmueble', 'ambiguo', 'revisar', 'no_disponible'];
const VIGENCIA = 12 * 3600_000;
const MAX_ANUNCIOS = 24;
const MAX_ENLACES = 12;
const EN_PARALELO = 4;

async function porTandas<T, R>(lista: T[], f: (x: T) => Promise<R>): Promise<R[]> {
  const salida: R[] = [];
  for (let i = 0; i < lista.length; i += EN_PARALELO) salida.push(...await Promise.all(lista.slice(i, i + EN_PARALELO).map(f)));
  return salida;
}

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
    if (!/^[0-9a-f-]{36}$/i.test(String(b.empresa_id || ''))) return json({ error: 'Falta la empresa' }, 400);
    const { data: m } = await admin.from('agenda_miembros').select('rol').eq('empresa_id', b.empresa_id).eq('usuario_id', u.user.id).eq('activo', true).maybeSingle();
    if (!m || !['administrador', 'coordinador'].includes(m.rol)) return json({ error: 'Sin permiso' }, 403);
    empresaId = b.empresa_id;

    const { data: leads, error } = await admin.from('agenda_leads')
      .select('id, portal, codigo_portal, url_portal, anuncio_revisado_en')
      .eq('empresa_id', empresaId).in('estado', ESTADOS).gte('recibido_en', new Date(Date.now() - 365 * 86400_000).toISOString())
      .order('recibido_en', { ascending: false }).limit(1000);
    if (error) throw error;

    type Grupo = { id: string; portal: string; codigo: string; url: string; revisado: number };
    const grupos = new Map<string, Grupo>();
    for (const l of leads || []) {
      const clave = `${l.portal}|${l.codigo_portal || l.url_portal || l.id}`;
      const g = grupos.get(clave) || { id: l.id, portal: l.portal, codigo: l.codigo_portal || '', url: '', revisado: 0 };
      g.url ||= portalDe(l.url_portal) === l.portal ? l.url_portal : '';
      g.revisado = Math.max(g.revisado, l.anuncio_revisado_en ? Date.parse(l.anuncio_revisado_en) : 0);
      grupos.set(clave, g);
    }
    // Primero los que nunca se han mirado; sin «forzar» no se repite lo revisado hace poco.
    const porRevisar = [...grupos.values()].filter((g) => b.forzar === true || Date.now() - g.revisado > VIGENCIA).sort((x, y) => x.revisado - y.revisado);

    const anuncios = await porTandas(porRevisar.slice(0, MAX_ANUNCIOS), async (g) => {
      const estado = await revisarAnuncio(g.portal, g.codigo, g.url);
      const revisado_en = new Date().toISOString();
      const cambio = admin.from('agenda_leads').update({ anuncio_estado: estado, anuncio_revisado_en: revisado_en }).eq('empresa_id', empresaId);
      const { error: e } = await (g.codigo ? cambio.eq('portal', g.portal).eq('codigo_portal', g.codigo) : cambio.eq('id', g.id));
      if (e) throw e;
      return { portal: g.portal, codigo: g.codigo, lead_id: g.id, estado, revisado_en };
    });

    // Enlaces que los clientes mandaron por WhatsApp: se revisan al vuelo, sin guardar nada.
    const sueltos = [...new Set((Array.isArray(b.enlaces) ? b.enlaces : []).map(String).filter((x: string) => x.length < 500 && portalDe(x)))].slice(0, MAX_ENLACES) as string[];
    const enlaces = await porTandas(sueltos, async (url) => ({ url, estado: await revisarAnuncio(portalDe(url), '', url) }));

    return json({ ok: true, anuncios, enlaces, pendientes: Math.max(0, porRevisar.length - anuncios.length) });
  } catch (_e) {
    if (empresaId) await registrarFallo(admin, { empresaId, modulo: 'leads', codigo: 'revisar_anuncios', operacion: 'verificar_anuncios', nivel: 'error' });
    return json({ error: 'No se pudieron revisar los anuncios. Inténtalo de nuevo.' }, 500);
  }
});
