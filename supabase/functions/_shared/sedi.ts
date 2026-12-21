// Cliente de SEDI ERP para Edge Functions. Solo lectura (rutas *Consultar de una lista permitida).
// - Pide un token NUEVO en cada pedido (login de integrador); nunca se guarda ni se devuelve.
// - Los 4 datos fijos viven en Vault (sql/150) y solo se leen con service_role.
// - Cada ruta debe estar habilitada en SEDI: Configuración > Avanzada > Panel de integraciones > «OTROS».
// - Se devuelven solo las columnas de la lista blanca: nada de nombres, correos ni celulares de propietarios o clientes.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

export type CredencialesSedi = { servidor: string; ClientID: string; IntegracionID: string; SucursalID: string; Usuario: string };

type Ruta = { ruta: string; conToken: boolean; columnas: readonly string[] };

// Lista permitida. Para agregar una ruta: habilitarla en SEDI, probarla y añadirla aquí con sus columnas.
export const RUTAS: Record<string, Ruta> = {
  inmuebles: {
    ruta: '/api_gbi/api/Inmuebles/InmueblesConsultar',
    conToken: false,
    columnas: ['InmuebleID', 'Consecutivo', 'Direccion', 'ValorCanon', 'ValorVenta', 'ValorAdministracionPlena', 'Banos', 'Habitaciones',
      'Parqueaderos', 'AreaConstruida', 'TipoOfertaID', 'TipoOfertaNombre', 'ProcesoID', 'Activo', 'EstadoInmueble', 'CiudadNombre',
      'LocalidadNombre', 'BarrioNombre', 'TipoInmuebleNombre', 'CantidadFotos', 'InmuebleEnCRM', 'UrlFoto', 'TotalRows'],
  },
  publicaciones: {
    ruta: '/API_CRM/api/Inmuebles/InmueblesPublicacionesConsultar',
    conToken: true,
    columnas: ['InmuebleID', 'Consecutivo', 'CodigoExterno', 'CodigoExternoComercial', 'TipoOfertaID', 'TipoOfertaNombre', 'SucursalID', 'Direccion',
      'Habitaciones', 'Banos', 'Parqueaderos', 'ValorCanon', 'ValorVenta', 'AreaPrivada', 'ProcesoID', 'MercadoLibre', 'MetroCuadrado',
      'MetroCuadradoTranID', 'FincaRaiz', 'CienCuadras', 'CienCuadrasPropertyID', 'Paxzu', 'Proppit', 'RestriccionesVisita', 'FechaPublicacion',
      'DiasPublicado', 'TipoInmuebleNombre', 'LocalidadNombre', 'BarrioNombre', 'CiudadNombre', 'EstadoProcesoInmuebleID', 'AsesorNombreCompleto',
      'EstadoInmuebleNombre', 'UbicacionLlaveNombre', 'UrlFoto', 'TotalRows'],
  },
};

// Filtros que se dejan pasar al cuerpo de cada pedido (el resto se ignora).
const FILTROS = ['InmuebleID', 'TipoOfertaID', 'CiudadID', 'TipoInmuebleID', 'EstadoProcesoInmuebleID', 'Publicado', 'PortalInmobiliarioID',
  'FechaPublicacionInicial', 'FechaPublicacionFinal', 'Consecutivo', 'Direccion', 'FullSearch', 'SortColumn', 'SortDirection'] as const;

export const MAX_FILAS = 200;

export async function pedir(url: string, init: RequestInit): Promise<Response> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 25_000);
  try { return await fetch(url, { ...init, signal: c.signal }); } finally { clearTimeout(t); }
}

/** Lee los datos de conexión desde Vault. Devuelve null si la empresa no los ha guardado. */
export async function credencialesSedi(admin: SupabaseClient, empresaId: string): Promise<CredencialesSedi | null> {
  const { data } = await admin.rpc('agenda_obtener_credenciales_sedi', { p_empresa_id: empresaId });
  const d = typeof data === 'string' ? JSON.parse(data) : data;
  if (!d?.servidor || !d?.ClientID || !d?.IntegracionID || !d?.SucursalID || !d?.Usuario) return null;
  return d as CredencialesSedi;
}

/** Login de integrador: cada llamada devuelve un token distinto. */
export async function generarToken(c: CredencialesSedi): Promise<{ jwt: string; guid: string }> {
  const r = await pedir(`https://${c.servidor}/API_SIS/api/Login/OauthTokenIntegrador`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ClientID: c.ClientID, IntegracionID: c.IntegracionID, SucursalID: c.SucursalID, Usuario: c.Usuario }),
  });
  if (!r.ok) throw new Error(`login_sedi_${r.status}`);
  const t = await r.json();
  if (!t?.AccessToken) throw new Error('login_sedi_sin_token');
  return { jwt: t.AccessToken, guid: t.Token };
}

// ---- Cruce de códigos de portal: SEDI (fuente de las publicaciones) frente a nuestra agenda ----
export type FilaAgenda = { numero_inmueble: number | string | null; codigo_fincaraiz?: string | null; codigo_metrocuadrado?: string | null; codigo_ciencuadras?: string | null };
const PORTALES = [
  { portal: 'fincaraiz', sedi: 'FincaRaiz', agenda: 'codigo_fincaraiz' },
  { portal: 'metrocuadrado', sedi: 'MetroCuadrado', agenda: 'codigo_metrocuadrado' },
  { portal: 'ciencuadras', sedi: 'CienCuadras', agenda: 'codigo_ciencuadras' },
] as const;
const limpio = (v: unknown) => String(v ?? '').trim().toUpperCase();

/** Compara los códigos de portal de SEDI con los de la agenda. Solo informa; no corrige nada. Sin datos personales: solo números y códigos. */
export function compararPortales(publicaciones: Record<string, unknown>[], agenda: FilaAgenda[]) {
  const enAgenda = new Map<number, FilaAgenda>();
  for (const a of agenda) { const n = Number(a.numero_inmueble); if (Number.isFinite(n) && n > 0) enAgenda.set(n, a); }
  const distintos: { numero: number; portal: string; sedi: string; agenda: string }[] = [];
  const faltanEnAgenda: { numero: number; portal: string; sedi: string }[] = [];
  const soloEnAgenda: { numero: number; portal: string; agenda: string }[] = [];
  const sinInmuebleEnAgenda: number[] = [];
  const vistos = new Set<number>();
  for (const p of publicaciones) {
    const n = Number(p.Consecutivo);
    if (!Number.isFinite(n)) continue;
    vistos.add(n);
    const a = enAgenda.get(n);
    const tieneCodigo = PORTALES.some((x) => limpio(p[x.sedi]));
    if (!a) { if (tieneCodigo) sinInmuebleEnAgenda.push(n); continue; }
    for (const x of PORTALES) {
      const s = limpio(p[x.sedi]), g = limpio(a[x.agenda]);
      if (s && g && s !== g) distintos.push({ numero: n, portal: x.portal, sedi: s, agenda: g });
      else if (s && !g) faltanEnAgenda.push({ numero: n, portal: x.portal, sedi: s });
      else if (!s && g) soloEnAgenda.push({ numero: n, portal: x.portal, agenda: g });
    }
  }
  // Inmuebles de la agenda con código que SEDI ni siquiera lista.
  for (const [n, a] of enAgenda) if (!vistos.has(n)) for (const x of PORTALES) if (limpio(a[x.agenda])) soloEnAgenda.push({ numero: n, portal: x.portal, agenda: limpio(a[x.agenda]) });
  return { distintos, faltanEnAgenda, soloEnAgenda, sinInmuebleEnAgenda };
}

export type Resultado = { ok: true; total: number | null; filas: Record<string, unknown>[] } | { ok: false; motivo: 'sin_permiso' | 'sesion' | 'error'; http: number };

/** Consulta una ruta de la lista permitida y devuelve solo las columnas permitidas. */
export async function consultarSedi(c: CredencialesSedi, nombre: string, filtros: Record<string, unknown> = {}, pagina = 1, filas = 50): Promise<Resultado> {
  const ruta = RUTAS[nombre];
  if (!ruta) throw new Error('ruta_no_permitida');
  const cuerpo: Record<string, unknown> = {};
  for (const k of FILTROS) if (filtros[k] !== undefined && filtros[k] !== null && filtros[k] !== '') cuerpo[k] = filtros[k];
  const tk = await generarToken(c);
  const r = await pedir(`https://${c.servidor}${ruta.ruta}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk.jwt}` },
    body: JSON.stringify({ ...(ruta.conToken ? { Token: tk.guid } : {}), ...cuerpo, Page: Math.max(1, pagina | 0), Rows: Math.min(MAX_FILAS, Math.max(1, filas | 0)) }),
  });
  if (r.status === 405) return { ok: false, motivo: 'sin_permiso', http: 405 };
  if (r.status === 401 || r.status === 403) return { ok: false, motivo: 'sesion', http: r.status };
  if (!r.ok) return { ok: false, motivo: 'error', http: r.status };
  const j = await r.json();
  const lista: Record<string, unknown>[] = Array.isArray(j) ? j : (j?.rows || j?.data || []);
  const filasOk = lista.map((f) => Object.fromEntries(ruta.columnas.filter((k) => k in f).map((k) => [k, f[k]])));
  const total = Number(filasOk[0]?.TotalRows ?? j?.total);
  return { ok: true, total: Number.isFinite(total) ? total : null, filas: filasOk };
}
