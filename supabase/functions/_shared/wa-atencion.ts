// Reglas de «cuándo y cómo pasa el bot a una persona». Funciones puras (sin base ni red) para poder probarlas.
// Idea central: la IA atiende primero y NUNCA escribe números de asesores; cuando de verdad hace falta una persona,
// el sistema decide: si hay alguien disponible, atiende por el mismo chat; si no, agrega el número configurado.
// deno-lint-ignore no-explicit-any
type Cfg = Record<string, any>;

export function waLink(num: unknown): string {
  const d = String(num ?? '').replace(/\D/g, '');
  return d ? `https://wa.me/${d.startsWith('57') || d.length > 10 ? d : '57' + d}` : '';
}

const llano = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// Números de asesores configurados (por ciudad; si no hay, los dos antiguos).
export function numerosAsesor(cfgWA: Cfg): { ciudad: string; enlace: string }[] {
  const c = (cfgWA.contactos || {}) as Cfg;
  const porCiudad = (Array.isArray(c.por_ciudad) ? c.por_ciudad : []).filter((x: Cfg) => x && x.ciudad && waLink(x.whatsapp))
    .map((x: Cfg) => ({ ciudad: String(x.ciudad).slice(0, 60), enlace: waLink(x.whatsapp) }));
  if (porCiudad.length) return porCiudad;
  const antiguos = [{ ciudad: 'Bogotá y Medellín', enlace: waLink(c.wa_bogota_medellin) }, { ciudad: 'Barranquilla', enlace: waLink(c.wa_barranquilla) }];
  return antiguos.filter((x) => x.enlace);
}

// Texto con el contacto directo. null = no se puede dar número (la empresa lo desactivó o no hay ninguno configurado).
export function mensajeContacto(cfgWA: Cfg, ciudad: string | null | undefined, motivo: 'sin_equipo' | 'sin_respuesta' = 'sin_equipo'): string | null {
  if (cfgWA.compartir_whatsapp_asesor === false) return null;
  const todos = numerosAsesor(cfgWA);
  if (!todos.length) return null;
  const pedida = llano(ciudad);
  const deLaCiudad = pedida ? todos.filter((x) => llano(x.ciudad).includes(pedida) || pedida.includes(llano(x.ciudad))) : [];
  const lista = deLaCiudad.length ? deLaCiudad : todos;
  const entrada = motivo === 'sin_respuesta'
    ? 'Seguimos pendientes de tu solicitud y no queremos hacerte esperar. Puedes escribirle directamente a un asesor aquí:'
    : 'En este momento no hay un asesor conectado a este chat. Puedes escribirle directamente aquí:';
  // Si todas las ciudades comparten un mismo número (central que transfiere), se muestra una sola vez.
  const porEnlace = new Map<string, string[]>();
  for (const x of lista) porEnlace.set(x.enlace, [...(porEnlace.get(x.enlace) || []), x.ciudad]);
  const lineas = porEnlace.size === 1 && lista.length > 1 ? [`• ${lista[0].enlace}`] : [...porEnlace].map(([enlace, ciudades]) => `• ${ciudades.join(', ')}: ${enlace}`);
  return `${entrada}\n${lineas.join('\n')}`;
}

// Indicación fija para el bot (va al final de las reglas y manda sobre ellas).
export const REGLA_PRIORITARIA = `═══════════════════════════════
REGLA PRIORITARIA SOBRE ASESORES (manda sobre cualquier regla anterior)
═══════════════════════════════
1. Primero intenta resolver tú: busca el inmueble, responde con los datos y da el enlace de ficha, de reserva o de consignación.
2. Pasa a una persona solo cuando de verdad haga falta: el cliente la pide, hay una queja o un problema, necesita un dato que no tienes para decidir, o quiere radicar papeles.
3. Cuando las reglas anteriores digan «dale el WhatsApp / el link del asesor», significa: emite [HUMANO:motivo breve]. NUNCA escribas números ni enlaces wa.me de asesores: si corresponde, el sistema los agrega solo.
4. Los contactos de contabilidad y de reparaciones locativas que traen las reglas sí puedes darlos.
5. Al emitir [HUMANO] la solicitud queda registrada: nunca digas que la transferencia falló o que no se pudo completar.`;

// Indicación variable según la situación del equipo en este momento.
export function instruccionEquipo(hayEquipo: boolean, puedeDarNumero: boolean): string {
  if (hayEquipo) return 'EQUIPO DISPONIBLE AHORA: SÍ. Si hace falta una persona, dile que un asesor le escribirá por este mismo chat en unos minutos y emite [HUMANO:motivo breve].';
  if (puedeDarNumero) return 'EQUIPO DISPONIBLE AHORA: NO. Si hace falta una persona, emite [HUMANO:motivo breve] y dile que su solicitud quedó registrada y que enseguida le aparece el contacto directo (el sistema lo agrega debajo de tu mensaje: tú no escribas números). No prometas respuesta inmediata por este chat.';
  return 'EQUIPO DISPONIBLE AHORA: NO. Si hace falta una persona, emite [HUMANO:motivo breve] y dile que su solicitud quedó registrada y que un asesor le contactará en horario de atención. No des números ni prometas respuesta inmediata.';
}

export const TONO = 'TONO OBLIGATORIO: español cálido y respetuoso, tuteando siempre al cliente (de «tú», nunca de «usted» ni de «vos»), aunque las frases de ejemplo de las reglas estén en «usted». Sin coloquialismos ni muletillas (nada de «ojo», «listo», «parce», «chévere», «de una», «tranquilo»). Frases completas, claras y breves; saludo y despedida corteses; a lo sumo un emoji sobrio y solo si aporta.';

// Red de seguridad: si la IA igual escribe un enlace de WhatsApp que no es de contabilidad ni de locativas, se quita esa línea.
export function quitarEnlacesDeAsesor(texto: string, cfgWA: Cfg): string {
  const c = (cfgWA.contactos || {}) as Cfg;
  const permitidos = [waLink(c.wa_contabilidad), waLink(c.wa_locativas)].filter(Boolean).map((e) => e.replace(/\D/g, ''));
  const re = /(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?phone=)\+?(\d+)/gi;
  const lineas = String(texto || '').split('\n').filter((l) => [...l.matchAll(re)].every((m) => permitidos.includes(m[1])));
  const limpio = lineas.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return limpio || (String(texto || '').trim() ? 'Un asesor te ayudará con tu solicitud.' : '');
}

// ¿La petición de ayuda es nueva? (nunca pidió, ya le contestó un asesor después, o la anterior tiene más de un día)
// Minutos sin que un asesor escriba para que la IA se reactive sola (0 = nunca). Manda el valor en minutos; si no, las horas antiguas.
export function minutosReactivar(cfgWA: Cfg): number {
  const m = Number(cfgWA?.contactos?.reactivar_ia_minutos);
  if (Number.isFinite(m) && m > 0) return m;
  const h = Number(cfgWA?.reactivar_ia_horas);
  return Number.isFinite(h) && h > 0 ? h * 60 : 0;
}

export function esPeticionNueva(pidioEn: string | null | undefined, ultimoAsesorEn: string | null | undefined, ahora = Date.now()): boolean {
  if (!pidioEn) return true;
  const p = new Date(pidioEn).getTime();
  if (ahora - p > 24 * 3600 * 1000) return true;
  return !!ultimoAsesorEn && new Date(ultimoAsesorEn).getTime() > p;
}

// ¿Ya toca el respaldo (enviar el número porque nadie contestó)?
export function tocaRespaldo(conv: Cfg, minutos: number | null | undefined, ultimoAsesorEn: string | null | undefined, ahora = Date.now()): boolean {
  if (!minutos || !conv.pidio_persona_en || conv.respaldo_enviado_en || !conv.requiere_atencion || conv.estado === 'cerrada') return false;
  const p = new Date(conv.pidio_persona_en).getTime();
  if (ahora - p < minutos * 60000 || ahora - p > 24 * 3600 * 1000) return false;
  return !(ultimoAsesorEn && new Date(ultimoAsesorEn).getTime() > p);
}

// Reparto por tema: entre los responsables disponibles, el que tenga menos conversaciones abiertas.
export function elegirResponsable(responsables: string[], disponibles: string[], cargas: Record<string, number>): string | null {
  const aptos = responsables.filter((id) => disponibles.includes(id));
  if (!aptos.length) return null;
  return [...aptos].sort((a, b) => (cargas[a] || 0) - (cargas[b] || 0) || a.localeCompare(b))[0];
}
