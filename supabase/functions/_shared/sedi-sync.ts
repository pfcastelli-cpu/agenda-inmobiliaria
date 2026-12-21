// Sincronización del inventario de SEDI hacia public.sedi_inmuebles (sql/151). Solo LEE de SEDI.
// - Un token nuevo por corrida (login de integrador); nunca se guarda.
// - Listado general (api_gbi InmueblesConsultar) + publicaciones (API_CRM) en pocas llamadas; cambia la "huella" → pide el detalle.
// - Detalle (api_gbi InmueblesDetalladoConsultar) solo de lo nuevo, lo que cambió y lo más antiguo, con tope de tiempo.
// - Se guardan únicamente columnas de lista blanca: nada de propietarios, cuentas bancarias, exarrendatarios ni copropiedad.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { generarToken, pedir, type CredencialesSedi } from './sedi.ts';

type Fila = Record<string, unknown>;
const PAGINA = 200;

export const num = (v: unknown): number | null => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
export const txt = (v: unknown): string | null => { if (v === null || v === undefined) return null; const s = String(v).trim(); return s === '' ? null : s; };
export const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const fechaIso = (v: unknown): string | null => { const s = txt(v); if (!s) return null; const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + '-05:00'); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
/** «COMISIÓN ESTANDAR (10,9%)» → 10.9 (mismo criterio que la hoja). */
export const porcentajeDeEtiqueta = (v: unknown): number | null => { const m = String(v ?? '').match(/([0-9]+(?:[.,][0-9]+)?)\s*%/); return m ? Number(m[1].replace(',', '.')) : null; };
const entero = (v: unknown): number | null => { const n = num(v); return n === null ? null : Math.round(n); };

export function huella(partes: unknown[]): string {
  const s = JSON.stringify(partes); let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + '.' + s.length;
}

/** Fila del espejo con lo que traen el listado general (g) y, si existe, las publicaciones (p). */
export function filaLista(empresaId: string, g: Fila, p: Fila | undefined, ahora: string) {
  const base = {
    empresa_id: empresaId, inmueble_id: Number(g.InmuebleID), consecutivo: Number(g.Consecutivo),
    estado_inmueble: txt(g.EstadoInmueble), activo: bool(g.Activo), en_crm: bool(g.InmuebleEnCRM), cantidad_fotos: entero(g.CantidadFotos),
    en_publicaciones: !!p, estado_crm: txt(p?.EstadoInmuebleNombre), fecha_publicacion: fechaIso(p?.FechaPublicacion),
    cod_fincaraiz: txt(p?.FincaRaiz), cod_metrocuadrado: txt(p?.MetroCuadrado), cod_ciencuadras: txt(p?.CienCuadras),
    cod_ciencuadras_id: txt(p?.CienCuadrasPropertyID),
    cod_paxzu: txt(p?.Paxzu), cod_proppit: txt(p?.Proppit), cod_mercadolibre: txt(p?.MercadoLibre),
    tipo_oferta: txt(g.TipoOfertaNombre), tipo_inmueble: txt(g.TipoInmuebleNombre), direccion: txt(g.Direccion),
    ciudad: txt(g.CiudadNombre), localidad: txt(g.LocalidadNombre), barrio: txt(g.BarrioNombre),
    habitaciones: entero(g.Habitaciones), banos: entero(g.Banos), parqueaderos: entero(g.Parqueaderos),
    valor_canon: num(g.ValorCanon), valor_venta: num(g.ValorVenta),
    visto_en_lista: true, lista_en: ahora,
  };
  // cod_ciencuadras_id no entra en la huella: no depende del detalle y así no se vuelve a pedir el detalle de todo el inventario.
  const { empresa_id: _e, lista_en: _l, cod_ciencuadras_id: _c, ...paraHuella } = base;
  return { ...base, huella_lista: huella(Object.values(paraHuella)) };
}

/** Columnas del detalle (api_gbi InmueblesDetalladoConsultar). d = data. */
export function filaDetalle(empresaId: string, d: Fila, ahora: string) {
  const ventaNombre = txt(d.VentaTarifaComisionNombre);
  return {
    empresa_id: empresaId, inmueble_id: Number(d.InmuebleID), consecutivo: Number(d.Consecutivo),
    uso_inmueble: txt(d.UsoInmuebleNombre), pais: txt(d.PaisNombre), latitud: num(d.Latitud), longitud: num(d.Longitud),
    asesor_captacion: txt(d.AsesorCaptacion), asesor_comercializacion: txt(d.AsesorComercializacion),
    ubicacion_llave: txt(d.UbicacionLlaveNombre), restricciones_visita: txt(d.RestriccionesVisita), descripcion: txt(d.Descripcion),
    canon_tarifa_etiqueta: txt(d.CanonTarifaComisionNombre), canon_tarifa_pct: num(d.CanonTarifaComisionPorcentaje) ?? porcentajeDeEtiqueta(d.CanonTarifaComisionNombre),
    administracion_tarifa_etiqueta: txt(d.AdministracionTarifaComisionNombre),
    venta_tarifa_etiqueta: ventaNombre, venta_tarifa_pct: num(d.VentaTarifaComisionPorcentaje) ?? porcentajeDeEtiqueta(ventaNombre),
    tiene_administracion: bool(d.TieneAdministracion), administracion_incluida: bool(d.AdmonIncluida),
    valor_admin_1: num(d.ValorAdministracionFecha1), valor_admin_2: num(d.ValorAdministracionFecha2), valor_admin_3: num(d.ValorAdministracionFecha3),
    dias_admin_1: entero(d.AdministracionFecha1), dias_admin_2: entero(d.AdministracionFecha2), dias_admin_3: entero(d.AdministracionFecha3),
    responsable_pago_administracion: txt(d.ResponsablePagoAdministracionNombre),
    asegura_canon: bool(d.AseguraCanon), asegura_administracion_ph: bool(d.AseguraAdministracionPH), pago_predial: bool(d.PagoPredial), pago_anticipado: bool(d.PagoAnticipado),
    area_construida: num(d.AreaConstruida), area_privada: num(d.AreaPrivada), estrato: txt(d.EstratoNombre),
    detalle_en: ahora,
  };
}

export class SinPermisoSedi extends Error {
  ruta: string;
  constructor(ruta: string) { super('sin_permiso_' + ruta); this.ruta = ruta; }
}

async function llamar(c: CredencialesSedi, jwt: string, guid: string, ruta: string, cuerpo: Fila, conToken: boolean): Promise<Fila> {
  const r = await pedir(`https://${c.servidor}${ruta}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
    body: JSON.stringify({ ...(conToken ? { Token: guid } : {}), ...cuerpo }),
  });
  if (r.status === 405) throw new SinPermisoSedi(ruta);
  if (!r.ok) throw new Error(`sedi_http_${r.status}`);
  return await r.json();
}

async function listarTodo(c: CredencialesSedi, jwt: string, guid: string, ruta: string, conToken: boolean): Promise<Fila[]> {
  const todo: Fila[] = [];
  for (let pagina = 1; pagina <= 12; pagina++) {
    const j = await llamar(c, jwt, guid, ruta, { Page: pagina, Rows: PAGINA }, conToken);
    const filas = (Array.isArray(j) ? j : (j.rows as Fila[] | undefined)) || [];
    todo.push(...filas);
    const total = num(filas[0]?.TotalRows);
    if (filas.length < PAGINA || (total !== null && todo.length >= total)) break;
  }
  return todo;
}

export type ResumenCorrida = {
  listado: number; publicaciones: number; nuevos: number; cambiados: number; detalle_pedidos: number; detalle_ok: number; detalle_error: number;
  no_vistos: number; pendientes_detalle: number; ms: number;
};

export async function sincronizar(admin: SupabaseClient, empresaId: string, c: CredencialesSedi, opc: { limiteDetalle?: number; presupuestoMs?: number; soloLista?: boolean } = {}): Promise<ResumenCorrida> {
  const t0 = Date.now();
  const limite = opc.limiteDetalle ?? 80, presupuesto = opc.presupuestoMs ?? 100_000;
  const ahora = new Date().toISOString();
  const tk = await generarToken(c);

  const generales = await listarTodo(c, tk.jwt, tk.guid, '/api_gbi/api/Inmuebles/InmueblesConsultar', false);
  const publicaciones = await listarTodo(c, tk.jwt, tk.guid, '/API_CRM/api/Inmuebles/InmueblesPublicacionesConsultar', true);
  if (generales.length === 0) throw new Error('sedi_listado_vacio'); // protege: nunca marcar todo como no visto por un listado vacío
  const pubPorId = new Map<number, Fila>(publicaciones.map((p) => [Number(p.InmuebleID), p]));

  const { data: existentes, error: eEx } = await admin.from('sedi_inmuebles').select('inmueble_id, huella_lista, detalle_en').eq('empresa_id', empresaId).limit(5000);
  if (eEx) throw eEx;
  const previo = new Map<number, { huella_lista: string | null; detalle_en: string | null }>((existentes || []).map((x) => [x.inmueble_id, x]));

  const filas = generales.filter((g) => Number.isFinite(Number(g.InmuebleID)) && Number.isFinite(Number(g.Consecutivo))).map((g) => filaLista(empresaId, g, pubPorId.get(Number(g.InmuebleID)), ahora));
  let nuevos = 0; const cambiados: number[] = [];
  for (const f of filas) {
    const p = previo.get(f.inmueble_id);
    if (!p) nuevos++; else if (p.huella_lista !== f.huella_lista) cambiados.push(f.inmueble_id);
  }
  for (let i = 0; i < filas.length; i += 200) {
    const { error } = await admin.from('sedi_inmuebles').upsert(filas.slice(i, i + 200), { onConflict: 'empresa_id,inmueble_id' });
    if (error) throw error;
  }
  const vistos = new Set(filas.map((f) => f.inmueble_id));
  const faltan = [...previo.keys()].filter((id) => !vistos.has(id));
  if (faltan.length) await admin.from('sedi_inmuebles').update({ visto_en_lista: false, lista_en: ahora }).eq('empresa_id', empresaId).in('inmueble_id', faltan);

  // Cola de detalle: nuevos y cambiados primero; después los de detalle más antiguo.
  const prioridad = new Set<number>([...filas.filter((f) => !previo.has(f.inmueble_id)).map((f) => f.inmueble_id), ...cambiados]);
  const resto = filas.map((f) => f.inmueble_id).filter((id) => !prioridad.has(id))
    .sort((a, b) => (previo.get(a)?.detalle_en ?? '') < (previo.get(b)?.detalle_en ?? '') ? -1 : 1);
  const cola = opc.soloLista ? [] : [...prioridad, ...resto].slice(0, limite);

  let ok = 0, err = 0, pedidos = 0;
  const pendientes = new Set<number>(cola);
  const trabajar = async () => {
    while (pendientes.size && Date.now() - t0 < presupuesto) {
      const id = pendientes.values().next().value as number; pendientes.delete(id); pedidos++;
      try {
        const j = await llamar(c, tk.jwt, tk.guid, '/api_gbi/api/Inmuebles/InmueblesDetalladoConsultar', { InmuebleID: id }, true);
        const d = j.data as Fila | undefined;
        if (!d || Number(d.InmuebleID) !== id) { err++; continue; }
        const { error } = await admin.from('sedi_inmuebles').upsert(filaDetalle(empresaId, d, new Date().toISOString()), { onConflict: 'empresa_id,inmueble_id' });
        if (error) err++; else ok++;
      } catch (e) { if (e instanceof SinPermisoSedi) throw e; err++; }
    }
  };
  await Promise.all([trabajar(), trabajar(), trabajar(), trabajar()]);

  return { listado: generales.length, publicaciones: publicaciones.length, nuevos, cambiados: cambiados.length, detalle_pedidos: pedidos, detalle_ok: ok, detalle_error: err, no_vistos: faltan.length, pendientes_detalle: pendientes.size, ms: Date.now() - t0 };
}
