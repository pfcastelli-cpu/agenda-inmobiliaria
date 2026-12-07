// Revisión del mensaje de un asesor antes de enviarlo: la IA solo debe corregir ortografía, tildes, puntuación y digitación.
// Aquí está la red de seguridad: si la IA reescribe de más, se descarta su texto y se deja el del asesor (nunca cambia el sentido).

const palabras = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

// Distancia entre dos listas de palabras (cuántas hay que cambiar, quitar o agregar).
function distancia(a: string[], b: string[]): number {
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let anterior = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const guardado = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, anterior + (a[i - 1] === b[j - 1] ? 0 : 1));
      anterior = guardado;
    }
  }
  return fila[b.length];
}

// Parte de las palabras que la sugerencia cambia respecto al original (0 = igual, 1 = todo distinto).
// Las tildes y la puntuación no cuentan: corregirlas es justo lo que se espera.
// Una palabra mal escrita sí cuenta como cambio, así que se deja un margen para corregir errores de digitación.
export function proporcionCambiada(original: string, sugerido: string): number {
  const a = palabras(original);
  const b = palabras(sugerido);
  const mayor = Math.max(a.length, b.length);
  return mayor ? distancia(a, b) / mayor : 0;
}

export const MAXIMO_CAMBIO = 0.25;

// Corrección mecánica (no depende de la IA): mayúscula al empezar cada línea y después de punto, ? o !, espacios dobles, espacio antes de la
// puntuación y punto final. Así un mensaje nunca sale «todo en minúscula y sin punto» aunque la IA se equivoque o no responda.
const ESTRUCTURA_ESPECIAL = /(https?:\/\/|www\.|@|\.(co|com|net|org)\b)/i;
export function corregirBasico(t: string): string {
  const lineas = t.replace(/\r/g, '').split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim());
  const mayus = (s: string) => s.replace(/^([¿¡"«(\-•*\s]*(?:\d+[.)]\s+)?)(\p{Ll})/u, (_m, pre: string, c: string) => pre + c.toUpperCase());
  const arreglada = lineas.map((l) => {
    if (!l) return l;
    let s = l.replace(/ +([,.;:!?])/g, '$1').replace(/([.!?]) +(\p{Ll})/gu, (_m, p: string, c: string) => `${p} ${c.toUpperCase()}`);
    s = mayus(s);
    return s;
  });
  // Punto final solo en el último renglón con texto, si termina en letra o número y no es un enlace, correo o lista.
  for (let i = arreglada.length - 1; i >= 0; i--) {
    if (!arreglada[i]) continue;
    const ultimo = arreglada[i].split(' ').pop() || '';
    if (/[\p{L}\p{N}\)]$/u.test(arreglada[i]) && !ESTRUCTURA_ESPECIAL.test(ultimo) && !/^(\p{N}+[.)]|[-•*])$/u.test(arreglada[i])) arreglada[i] += '.';
    break;
  }
  return arreglada.join('\n').trim();
}

// Seguro para «Mejorar la redacción»: la versión mejorada debe decir LO MISMO que el mensaje base. Si cambia cifras, enlaces, agrega o quita
// preguntas o negaciones, pierde demasiadas ideas o se infla/encoge mucho, se descarta y se queda el mensaje corregido.
const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const cifras = (t: string) => (t.match(/\d[\d.,:]*/g) || []).map((x) => x.replace(/\D/g, '')).filter(Boolean).sort().join('|');
const enlaces = (t: string) => (t.match(/https?:\/\/\S+|www\.\S+/gi) || []).map((x) => x.replace(/[.,;)]+$/, '').toLowerCase()).sort().join('|');
const tieneNegacion = (t: string) => /\b(no|nunca|jamas|ni|sin|tampoco)\b/.test(sinTildes(t));
export function conservaSentido(base: string, mejora: string): { ok: boolean; motivo: string } {
  if (cifras(base) !== cifras(mejora)) return { ok: false, motivo: 'cambiaba cifras, fechas u horas' };
  if (enlaces(base) !== enlaces(mejora)) return { ok: false, motivo: 'cambiaba un enlace' };
  if ((base.match(/\?/g) || []).length !== (mejora.match(/\?/g) || []).length) return { ok: false, motivo: 'cambiaba preguntas por afirmaciones (o al revés)' };
  if (tieneNegacion(base) !== tieneNegacion(mejora)) return { ok: false, motivo: 'cambiaba una negación' };
  if (mejora.length > base.length * 1.6 + 40 || mejora.length < base.length * 0.5) return { ok: false, motivo: 'agregaba o quitaba demasiado texto' };
  const clave = palabras(base).filter((w) => w.length >= 5);
  if (clave.length) {
    const raices = palabras(mejora).map((w) => w.slice(0, 5));
    const conservadas = clave.filter((w) => raices.includes(w.slice(0, 5))).length;
    if (conservadas / clave.length < 0.6) return { ok: false, motivo: 'perdía ideas del mensaje original' };
  }
  return { ok: true, motivo: '' };
}

export interface Revision { veredicto: string; errores_ortografia: boolean; texto_sugerido: string; cambios: string[]; alertas: string[] }

// Si la IA reescribió demasiado (y no es por un riesgo legal), se conserva el mensaje del asesor tal cual.
export function limitarReescritura(original: string, r: Revision): Revision & { reescritura_descartada: boolean } {
  if (r.veredicto === 'no_enviar' || r.texto_sugerido.trim() === original.trim()) return { ...r, reescritura_descartada: false };
  if (proporcionCambiada(original, r.texto_sugerido) <= MAXIMO_CAMBIO) return { ...r, reescritura_descartada: false };
  return {
    ...r,
    veredicto: 'ok',
    texto_sugerido: original,
    cambios: ['La IA proponía reescribir el mensaje; se conservó el suyo tal como lo escribió.'],
    reescritura_descartada: true,
  };
}
