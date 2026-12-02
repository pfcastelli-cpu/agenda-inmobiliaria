// Reglas puras para escribir con plantilla a un número nuevo (se prueban sin red).
// deno-lint-ignore no-explicit-any
type Cfg = Record<string, any>;

export function normalizarCelular(v: unknown): string | null {
  const d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('3')) return '57' + d;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

// true = se puede enviar; texto = por qué no.
export function destinoPermitido(cfg: Cfg, telefono: string): true | string {
  if ((cfg.numeros_bloqueados || []).includes(telefono)) return 'Ese número está bloqueado en los ajustes de WhatsApp.';
  if (cfg.modo === 'nuevo') return true;
  if (cfg.modo === 'anterior') return 'El bot nuevo está apagado (modo anterior).';
  if ((cfg.numeros_prueba || []).includes(telefono)) return true;
  return 'Mientras no esté activo el «Bot nuevo», solo puedes escribir a tus números de prueba.';
}

export function textoDePlantilla(def: Cfg, params: string[]): string {
  return String(def.texto || `Plantilla ${def.nombre}`).replace(/\{\{(\d+)\}\}/g, (_m, n) => params[Number(n) - 1] ?? '');
}
