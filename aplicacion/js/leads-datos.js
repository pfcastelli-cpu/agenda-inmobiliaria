// Lógica pura del módulo «Leads» (sin DOM ni base): agrupar enlaces con errores y sugerir inmuebles parecidos.
import { urlAnuncio } from '../../supabase/functions/_shared/anuncios.ts';

export { urlAnuncio };
export const PORTALES = { ciencuadras: 'Ciencuadras', metrocuadrado: 'Metrocuadrado', fincaraiz: 'Fincaraíz', web: 'Página web', whatsapp: 'WhatsApp', otro: 'Otro' };
export const ESTADOS = {
  nuevo: 'Identificado', enviado: 'Correo enviado', sin_inmueble: 'Sin inmueble', ambiguo: 'Varios inmuebles', revisar: 'Revisar',
  no_disponible: 'Ya no disponible', duplicado: 'Repetido', sin_correo: 'Sin correo', error: 'Falló el correo',
};
export const POR_RESOLVER = ['sin_inmueble', 'ambiguo', 'revisar'];            // admiten asignar el inmueble a mano
export const CON_OPCIONES = ['sin_inmueble', 'ambiguo', 'revisar', 'no_disponible']; // admiten «ya no está disponible»
export const CON_ERROR = CON_OPCIONES;

export const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Solo http(s): un enlace que venga de un correo nunca se pinta como javascript: ni datos. */
export function urlSegura(u) {
  const t = String(u ?? '').trim();
  return /^https?:\/\/[^\s"'<>]+$/i.test(t) ? t : '';
}

export function telefonoWa(t) {
  const d = String(t ?? '').replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('3')) return '57' + d;
  return d.length >= 11 && d.length <= 15 ? d : '';
}

export function sugerencia(estado) {
  if (estado === 'sin_inmueble') return 'El anuncio está en el portal pero ese código no existe en el sistema. Despublicarlo en el portal si ya se retiró en SEDI, o corregir el código si sigue disponible.';
  if (estado === 'ambiguo') return 'El mismo código está en varios inmuebles. Dejarlo solo en el correcto.';
  if (estado === 'revisar') return 'El anuncio y la ficha no coinciden (arriendo / venta). Corregir el anuncio en el portal o la ficha en SEDI.';
  if (estado === 'no_disponible') return 'El inmueble ya no está disponible y el anuncio sigue activo. Despublicarlo en el portal.';
  return '';
}

/** Qué hacer según el problema y lo que se vio al entrar al anuncio. */
export function consejoAnuncio(estado, anuncio) {
  if (anuncio === 'retirado') return 'El anuncio ya no está publicado: no hay nada que corregir en el portal. A quien siga sin respuesta, envíale opciones.';
  if (anuncio === 'publicado') return `El anuncio sigue publicado. ${sugerencia(estado)}`;
  return sugerencia(estado);
}
export const ANUNCIO = { publicado: 'Sigue publicado', retirado: 'Ya no está publicado', sin_comprobar: 'No se pudo comprobar: ábrelo' };

/** Un renglón por anuncio con problema (portal + código), con cuántas personas ha afectado. */
export function agruparErrores(leads) {
  const mapa = new Map();
  for (const l of leads) {
    if (!CON_ERROR.includes(l.estado)) continue;
    const clave = `${l.portal}|${l.codigo_portal || l.url_portal || l.id}`;
    let g = mapa.get(clave);
    if (!g) {
      g = { clave, portal: l.portal, codigo: l.codigo_portal || '', url: '', anuncio: '', revisado: '', estado: l.estado, motivo: l.motivo || '', numero: l.numero_inmueble || null, total: 0, personas: new Set(), sinResponder: 0, ultimo: l.recibido_en, leads: [] };
      mapa.set(clave, g);
    }
    g.total += 1;
    g.personas.add(l.email_norm || l.telefono_norm || l.id);
    if (!l.atendido_en && !l.opciones_enviadas_en) g.sinResponder += 1;
    if (!g.url) g.url = urlSegura(l.url_portal);
    if (l.anuncio_revisado_en && String(l.anuncio_revisado_en) > g.revisado) { g.revisado = String(l.anuncio_revisado_en); g.anuncio = l.anuncio_estado || ''; }
    if (String(l.recibido_en) >= String(g.ultimo)) { g.ultimo = l.recibido_en; g.estado = l.estado; g.motivo = l.motivo || ''; }
    g.leads.push(l);
  }
  return [...mapa.values()].map((g) => ({ ...g, personas: g.personas.size, url: g.url || urlAnuncio(g.portal, g.codigo) }))
    .sort((a, b) => String(b.ultimo).localeCompare(String(a.ultimo)));
}

const valorDe = (i) => Number(String(i.tipo_oferta).toLowerCase() === 'venta' ? i.valor_venta : i.valor_canon) || 0;

/** Qué se sabe del inmueble que pidió el cliente: de su ficha si se identificó; si no, de la dirección del anuncio. */
export function pistasDelLead(lead, inmuebles) {
  const base = inmuebles.find((i) => i.id === lead.inmueble_id);
  if (base) return { operacion: sinTildes(lead.operacion_portal || base.tipo_oferta), ciudad: sinTildes(base.ciudad), tipo: sinTildes(base.tipo_inmueble), zona: sinTildes(base.barrio), valor: valorDe(base), habitaciones: base.habitaciones || 0, excluir: base.numero_inmueble };
  const texto = sinTildes(`${lead.url_portal || ''} ${lead.mensaje || ''}`).replace(/[-_/+]/g, ' ');
  const buscar = (campo) => [...new Set(inmuebles.map((i) => sinTildes(i[campo])).filter((v) => v.length > 3))]
    .filter((v) => texto.includes(v.replace(/,.*$/, '').trim())).sort((a, b) => b.length - a.length)[0] || '';
  const operacion = sinTildes(lead.operacion_portal) || (/\barriendo\b/.test(texto) ? 'arriendo' : /\bventa\b/.test(texto) ? 'venta' : '');
  return { operacion, ciudad: buscar('ciudad'), tipo: buscar('tipo_inmueble'), zona: buscar('barrio'), valor: 0, habitaciones: 0, excluir: null };
}

/** Inmuebles disponibles ordenados por parecido. La operación (arriendo/venta) y la ciudad conocidas son obligatorias. */
export function sugerirInmuebles(lead, inmuebles, limite = 12) {
  const p = pistasDelLead(lead, inmuebles);
  return inmuebles
    .filter((i) => i.disponible && i.numero_inmueble !== p.excluir)
    .filter((i) => !p.operacion || sinTildes(i.tipo_oferta) === p.operacion)
    .filter((i) => !p.ciudad || sinTildes(i.ciudad) === p.ciudad)
    .map((i) => {
      let puntos = 0;
      if (p.tipo && sinTildes(i.tipo_inmueble) === p.tipo) puntos += 4;
      if (p.zona && sinTildes(i.barrio) === p.zona) puntos += 3;
      const v = valorDe(i);
      if (p.valor && v) puntos += Math.max(0, 3 - Math.abs(v - p.valor) / p.valor * 10);
      if (p.habitaciones && i.habitaciones) puntos += Math.max(0, 2 - Math.abs(i.habitaciones - p.habitaciones));
      return { inmueble: i, puntos };
    })
    .sort((a, b) => b.puntos - a.puntos || a.inmueble.numero_inmueble - b.inmueble.numero_inmueble)
    .slice(0, limite)
    .map((x) => x.inmueble);
}
