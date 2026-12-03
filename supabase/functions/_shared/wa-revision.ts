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
