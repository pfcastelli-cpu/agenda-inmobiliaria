// Edge Function: sedi-sincronizar   (PÚBLICA, --no-verify-jwt; la credencial es el encabezado x-cron-secreto, o la sesión de un administrador). Requiere sql/150 y sql/151.
// La llama el reloj de sql/152 cada 15 minutos. Copia el inventario de SEDI (API, solo lectura) a public.sedi_inmuebles.
// Si sedi_sync_estado.aplicar_a_agenda es true, al final llama a sedi_aplicar_a_agenda (sql/153) para actualizar agenda_inmuebles.
//   { empresa_id?, limite_detalle?, solo_lista? }  → { ok, empresas: [{ empresa_id, resumen | error }] }
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { credencialesSedi } from '../_shared/sedi.ts';
import { SinPermisoSedi, sincronizar } from '../_shared/sedi-sync.ts';
import { registrarFallo } from '../_shared/fallos.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CRON_SECRETO = Deno.env.get('CRON_ENCUESTAS_SECRETO') || '';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const b = await req.json().catch(() => ({}));

  // Autorización: secreto del reloj o administrador activo de la empresa pedida.
  const dado = req.headers.get('x-cron-secreto') || '';
  let autorizado = !!CRON_SECRETO && dado === CRON_SECRETO;
  if (!autorizado) {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = jwt ? await admin.auth.getUser(jwt) : { data: null };
    if (u?.user && GUID.test(String(b.empresa_id || ''))) {
      const { data: m } = await admin.from('agenda_miembros').select('rol').eq('empresa_id', b.empresa_id).eq('usuario_id', u.user.id).eq('activo', true).maybeSingle();
      autorizado = !!m && m.rol === 'administrador';
    }
  }
  if (!autorizado) return json({ ok: false, error: 'No autorizado.' }, 401);

  let empresas: string[] = [];
  if (GUID.test(String(b.empresa_id || ''))) empresas = [b.empresa_id];
  else {
    const { data } = await admin.from('agenda_empresas').select('id').limit(200);
    empresas = (data || []).map((e: { id: string }) => e.id);
  }

  const salida: Record<string, unknown>[] = [];
  for (const empresaId of empresas) {
    try {
      const cred = await credencialesSedi(admin, empresaId);
      if (!cred) continue; // esta empresa no usa SEDI
      const resumen = await sincronizar(admin, empresaId, cred, { limiteDetalle: Math.min(300, Number(b.limite_detalle) || 80), soloLista: b.solo_lista === true });
      let aplicado: unknown = null;
      const { data: est } = await admin.from('sedi_sync_estado').select('aplicar_a_agenda').eq('empresa_id', empresaId).maybeSingle();
      if (est?.aplicar_a_agenda) {
        const { data, error } = await admin.rpc('sedi_aplicar_a_agenda', { p_empresa_id: empresaId });
        aplicado = error ? { error: 'no_se_pudo_aplicar' } : data;
        if (error) await registrarFallo(admin, { empresaId, modulo: 'sedi', codigo: 'aplicar_agenda', operacion: 'sedi_sincronizar', nivel: 'error' });
      }
      await admin.from('sedi_sync_estado').upsert({ empresa_id: empresaId, ultima_corrida_en: new Date().toISOString(), ultima_corrida: { ...resumen, aplicado }, ultimo_error: null }, { onConflict: 'empresa_id' });
      salida.push({ empresa_id: empresaId, resumen, aplicado });
    } catch (e) {
      const codigo = e instanceof SinPermisoSedi ? 'sin_permiso_' + e.ruta.split('/').pop()?.toLowerCase() : String((e as Error)?.message || 'error').slice(0, 80);
      await admin.from('sedi_sync_estado').upsert({ empresa_id: empresaId, ultimo_error: codigo, ultimo_error_en: new Date().toISOString() }, { onConflict: 'empresa_id' });
      await registrarFallo(admin, { empresaId, modulo: 'sedi', codigo: 'sincronizar', operacion: 'sedi_sincronizar', nivel: 'error' });
      salida.push({ empresa_id: empresaId, error: codigo });
    }
  }
  return json({ ok: true, empresas: salida });
});
