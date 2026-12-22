// Días en que la empresa no trabaja (festivos y cierres propios): no se muestran para elegir.
// La base igual rechaza esas fechas; si la consulta falla, la página sigue funcionando.
import { supabase } from './cliente-supabase.js';

let cache = new Set();

export async function cargarDiasCerrados(host = window.location.hostname) {
  try {
    const { data } = await supabase.rpc('agenda_dias_no_laborales_publicos', { p_host: host });
    if (Array.isArray(data)) cache = new Set(data.map(String));
  } catch {
    /* sin la lista se muestran todos los días */
  }
}

export function esDiaCerrado(fecha) {
  const d = (n) => String(n).padStart(2, '0');
  return cache.has(`${fecha.getFullYear()}-${d(fecha.getMonth() + 1)}-${d(fecha.getDate())}`);
}
