// Edge Function: recibir-pendiente-correo  (PÚBLICA, --no-verify-jwt; se protege con el secreto PENDIENTES_CORREO_SECRETO)
// Recibe desde el vigilante de correos (Apps Script) hilos ya clasificados — asambleas, terminaciones y entregas — y los
// guarda como pendientes (agenda_pendiente_ingestar, sql/111). Acepta un solo registro o una lista en `items`.
// Cada registro: { tipo, clave, numero_inmueble?, titulo, detalle?, fecha_limite? (AAAA-MM-DD), datos?, cerrar?, nota_cierre? }
import { createClient } from 'jsr:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SECRETO = Deno.env.get('PENDIENTES_CORREO_SECRETO') || '';

const json = (c: unknown, status = 200) =>
  new Response(JSON.stringify(c), { status, headers: { 'Content-Type': 'application/json' } });

function iguales(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const txt = (v: unknown, max: number) => String(v ?? '').slice(0, max);
const TIPOS = new Set(['asamblea', 'terminacion', 'entrega', 'respuesta', 'otro']);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);
  const dado = req.headers.get('x-pendientes-secreto') || '';
  if (!SECRETO || !iguales(dado, SECRETO)) return json({ ok: false, error: 'No autorizado.' }, 401);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ ok: false, error: 'Cuerpo inválido.' }, 400); }

  const crudos = Array.isArray(b.items) ? b.items : [b];
  if (crudos.length > 200) return json({ ok: false, error: 'Máximo 200 registros por envío.' }, 400);
  const items = [];
  for (const r of crudos as Record<string, unknown>[]) {
    const tipo = txt(r.tipo, 20);
    const clave = txt(r.clave, 300);
    const titulo = txt(r.titulo, 300);
    if (!TIPOS.has(tipo) || !clave || !titulo) continue;
    // `datos` solo admite valores simples y con tope: es texto que viene de correos de terceros.
    const datos: Record<string, unknown> = {};
    if (r.datos && typeof r.datos === 'object') {
      for (const [k, v] of Object.entries(r.datos as Record<string, unknown>).slice(0, 30)) {
        if (typeof v === 'string') datos[txt(k, 40)] = txt(v, 600);
        else if (typeof v === 'number' || typeof v === 'boolean') datos[txt(k, 40)] = v;
      }
    }
    items.push({
      tipo, clave, titulo, detalle: txt(r.detalle, 2000), numero_inmueble: txt(r.numero_inmueble, 9),
      fecha_limite: txt(r.fecha_limite, 10), datos, cerrar: r.cerrar === true ? 'true' : 'false', nota_cierre: txt(r.nota_cierre, 300),
    });
  }
  if (!items.length) return json({ ok: false, error: 'Ningún registro válido.' }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: empresa } = await admin.from('agenda_empresas').select('id').eq('slug', txt(b.empresa_slug, 60) || 'patrimonios').maybeSingle();
  if (!empresa) return json({ ok: false, error: 'Empresa no encontrada.' }, 404);

  const { data, error } = await admin.rpc('agenda_pendiente_ingestar', { p_empresa_id: empresa.id, p_items: items });
  if (error) return json({ ok: false, error: 'No se pudo guardar.', detalle: error.message }, 500);
  return json({ ok: true, ...data });
});
