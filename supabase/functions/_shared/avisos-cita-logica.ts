// Reglas puras de los avisos de cita (probadas en tests/avisos-cita.test.mjs). Las horas son de Bogotá.

/** Reloj de pared de Bogotá (UTC−5, sin horario de verano) expresado como si fuera UTC. */
export function reloj(ahoraMs: number) {
  const pared = ahoraMs - 5 * 3600_000;
  const iso = new Date(pared).toISOString();
  const manana = new Date(pared + 24 * 3600_000).toISOString().slice(0, 10);
  return { pared, fecha: iso.slice(0, 10), manana, hora: Number(iso.slice(11, 13)) };
}

export const minutosHasta = (fecha: string, hora: string, pared: number) =>
  (Date.parse(`${fecha}T${hora.slice(0, 5)}:00Z`) - pared) / 60_000;

/** Qué recordatorio toca ahora al cliente o al arrendatario; null si ninguno. */
export function ventanaVisitante(c: { fecha: string; hora_inicio: string; confirmado: boolean }, ahoraMs: number): 'dia' | '2h' | '1h' | null {
  const r = reloj(ahoraMs);
  const faltan = minutosHasta(c.fecha, c.hora_inicio, r.pared);
  if (faltan > 60 && faltan <= 120) return '2h';
  if (faltan > 10 && faltan <= 60) return '1h';
  // El del día anterior para quien NO ha confirmado ya lo mandan recordar-cliente y recordar-arrendatario.
  if (c.confirmado && c.fecha === r.manana && r.hora >= 8 && r.hora < 20) return 'dia';
  return null;
}

/** El asesor solo recibe recordatorio una hora antes. */
export function tocaAsesor(fecha: string, hora: string, ahoraMs: number): boolean {
  const faltan = minutosHasta(fecha, hora, reloj(ahoraMs).pared);
  return faltan > 10 && faltan <= 60;
}

/** El resumen de mañana sale al final del día. */
export const horaDeResumen = (ahoraMs: number) => {
  const h = reloj(ahoraMs).hora;
  return h >= 18 && h < 22;
};

export function formatearFecha(fecha: string) {
  const d = new Date(`${fecha}T12:00:00Z`);
  return d.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export function formatearHora(hora: string) {
  const [h, m] = hora.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'p. m.' : 'a. m.'}`;
}

export const TITULOS: Record<string, string> = {
  nueva: 'Nueva cita en tu agenda',
  cambio: 'Cambió el horario de una cita',
  cancelada: 'Se canceló una cita',
  retirada: 'Una cita salió de tu agenda',
  asignada: 'Te asignaron una cita',
};
