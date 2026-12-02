// Búsqueda guardada por un interesado (sql/134): qué inmuebles le sirven y cuándo toca escribirle.

export interface Busqueda {
  operacion?: string; ciudad?: string; tipo?: string; localidades?: string[]; barrio?: string;
  presupuesto?: number; habitaciones?: number; parqueadero?: boolean; nota?: string;
}
// deno-lint-ignore no-explicit-any
type Inmueble = Record<string, any>;

const norm = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const precioDe = (i: Inmueble) => Number(norm(i.tipo_oferta) === 'venta' ? i.valor_venta : i.valor_canon) || 0;

/** Estricto a propósito: se le prometió avisar de lo que busca. Se tolera 5 % por encima del presupuesto. */
export function coincide(b: Busqueda, i: Inmueble): boolean {
  if (!b?.operacion || !b.ciudad || !i.disponible) return false;
  if (norm(i.tipo_oferta) !== norm(b.operacion) || norm(i.ciudad) !== norm(b.ciudad)) return false;
  if (b.tipo && norm(i.tipo_inmueble) !== norm(b.tipo)) return false;
  if (b.presupuesto && (!precioDe(i) || precioDe(i) > b.presupuesto * 1.05)) return false;
  if (b.habitaciones && Number(i.habitaciones || 0) < b.habitaciones) return false;
  if (b.parqueadero && Number(i.parqueaderos || 0) < 1) return false;
  const localidades = (b.localidades || []).map(norm).filter(Boolean);
  const barrio = norm(b.barrio);
  if (!localidades.length && !barrio) return true;
  // La zona vale por cualquiera de las dos: una localidad marcada o el barrio escrito.
  return localidades.includes(norm(i.localidad)) || (barrio.length > 2 && norm(i.barrio).includes(barrio));
}

/** Hasta 4 que le sirven y que no se le han enviado, del más barato al más caro. */
export function paraEnviar(b: Busqueda, inmuebles: Inmueble[], yaEnviados: number[], tope = 4): Inmueble[] {
  const vistos = new Set((yaEnviados || []).map(Number));
  return inmuebles.filter((i) => !vistos.has(Number(i.numero_inmueble)) && coincide(b, i))
    .sort((x, y) => precioDe(x) - precioDe(y)).slice(0, tope);
}

const ESPERA: Record<string, number> = { inmediata: 20, semanal: 7 * 24, mensual: 30 * 24 };   // horas entre correos

/** No si se dio de baja, si pasaron 12 meses desde que autorizó o si el último correo es muy reciente. */
export function tocaEnviar(a: { baja_en?: string | null; aceptado_en: string; ultimo_envio_en?: string | null; frecuencia: string }, ahora = Date.now()): boolean {
  if (a.baja_en || ahora - Date.parse(a.aceptado_en) > 365 * 86400_000) return false;
  return !a.ultimo_envio_en || ahora - Date.parse(a.ultimo_envio_en) >= (ESPERA[a.frecuencia] ?? ESPERA.semanal) * 3600_000;
}

export function resumenBusqueda(b: Busqueda): string {
  const zonas = [...(b.localidades || []), b.barrio].filter(Boolean).join(', ');
  return [b.tipo || 'inmueble', `en ${b.operacion}`, b.ciudad, zonas && `zona: ${zonas}`,
    b.presupuesto ? `hasta $${Math.round(b.presupuesto).toLocaleString('es-CO')}` : '',
    b.habitaciones ? `${b.habitaciones} o más habitaciones` : '', b.parqueadero ? 'con parqueadero' : '', b.nota ? `«${b.nota}»` : '']
    .filter(Boolean).join(' · ');
}
