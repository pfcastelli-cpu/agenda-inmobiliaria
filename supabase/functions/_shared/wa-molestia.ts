// Detección de cliente molesto o de «nadie me responde» por palabras (sin IA ni costo), para cualquier modo del interruptor.
// Solo marca la conversación para que la vea una persona: no envía nada al cliente ni toca `pidio_persona_en` (respaldo automático).
// Los patrones se comparan contra el texto en minúsculas y sin tildes.

export const PREFIJO_MOLESTIA = 'Cliente molesto';

const SIN_RESPUESTA: RegExp[] = [
  /\b(no|nunca) me (han |ha )?(responde|responden|respondio|respondieron|respondido|contesta|contestan|contesto|contestaron|contestado)\b/,
  /\bnadie (me |nos )?(responde|respondio|contesta|contesto|atiende|atendio|llama|llamo|ha respondido|ha contestado|ha llamado)\b/,
  /\bno (me )?(han|ha) (llamado|escrito|contactado|respondido|contestado)\b/,
  /\b(no|nunca) (me )?(contestan|contesta|responden|responde) (el |al |las |los )?(telefono|celular|numero|llamadas?|mensajes?)\b/,
  /\bpor ?que no (me )?(contestan|responden)\b/,
  /\b(me|nos) (esta|estan) ignorando\b/,
  /\b(sigo|seguimos|me quede|me dejaron) esperando\b/,
  /\bllevo (\S+ ){0,3}esperando\b/,
  /\b(le|les) he (escrito|llamado|marcado) (\S+ ){0,2}(veces|dias)\b/,
  /\b(ya )?(le|les) he (escrito|llamado|marcado) (muchas|varias)\b/,
  /\bme dejaron (plantad[oa]|metid[oa])\b/,
  /\b(el|la) asesora? (nunca |no )(llego|aparecio|se presento|asistio|contesta|responde)\b/,
];

const MOLESTIA: RegExp[] = [
  /\b(estoy|estamos|me siento) (muy |bastante |super )?(molest[oa]s?|indignad[oa]s?|decepcionad[oa]s?|inconformes?|aburrid[oa]s?)\b/,
  /\bque (molestia|falta de respeto|falta de seriedad|mal servicio|mala atencion|pesim[oa]|abuso)\b/,
  /\b(pesim[oa]s?) (servicio|atencion|experiencia)\b|\b(servicio|atencion|experiencia) (es )?pesim[oa]\b/,
  /\b(mal|mala) (servicio|atencion)\b/,
  /\bfalta de (respeto|seriedad|profesionalismo)\b/,
  /\b(poco|nada) (serios?|profesionales?)\b/,
  /\b(poner|presentar|radicar|interponer|tengo) (una )?(queja|reclamo|denuncia)\b/,
  /\b(los|las) voy a (denunciar|demandar|reportar)\b|\bvoy a (denunciar|demandar)\b/,
  /\bson (unos )?(estafadores|ladrones)\b/,
];

const llano = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function detectarMolestia(texto: unknown): 'sin_respuesta' | 'molestia' | null {
  const t = llano(texto);
  if (!t) return null;
  if (SIN_RESPUESTA.some((r) => r.test(t))) return 'sin_respuesta';
  return MOLESTIA.some((r) => r.test(t)) ? 'molestia' : null;
}

// Texto que se ve en la bandeja y en la alerta global; siempre empieza por PREFIJO_MOLESTIA.
export function motivoMolestia(tipo: 'sin_respuesta' | 'molestia', texto: string): string {
  const cita = String(texto).replace(/\s+/g, ' ').trim();
  return `${PREFIJO_MOLESTIA}${tipo === 'sin_respuesta' ? ' (dice que nadie le responde)' : ''}: «${cita.length > 120 ? cita.slice(0, 117) + '…' : cita}»`;
}

// Filtro para avisar una sola vez: solo actualiza (y entonces se manda correo) si la conversación no estaba ya marcada por molestia.
export const SOLO_SI_NO_ESTABA_AVISADA = `requiere_atencion.eq.false,motivo_pausa.is.null,motivo_pausa.not.like."${PREFIJO_MOLESTIA}*"`;

// ¿A quién se le avisa? Tema comercial (interesado en arrendar, comprar o consignar) -> los correos comerciales de la ciudad del inmueble.
// Cualquier otro tema (arriendo vigente, reparación locativa, pagos, entrega…) o sin clasificar -> correo de solicitudes.
const COMERCIALES = ['interesado_arriendo', 'interesado_compra', 'consignacion'];
const TEMAS_NO_COMERCIALES = /locativ|contab|solicitud|entrega|reparac|pago|administr/;
const PALABRAS_NO_COMERCIALES = /\b(reparacion|reparaciones|arreglo|arreglos|filtracion|humedad|goteras?|danos?|canon|contrato|administracion|cobro|factura|pago|pagos|entrega|devolucion|deposito|renovacion|terminacion|locativ\w*)\b/;
const correos = (v: unknown) => String(v ?? '').split(/[,;\s]+/).filter((x) => x.includes('@'));

export interface ContextoDestino {
  contactos?: Record<string, any>; perfiles?: string[]; temaClave?: string | null; mensaje?: string; ciudad?: string | null;
}

export function esComercial(c: ContextoDestino): boolean {
  const perfiles = c.perfiles || [];
  if (!perfiles.some((p) => COMERCIALES.includes(p)) || perfiles.includes('arrendatario')) return false;
  if (c.temaClave && TEMAS_NO_COMERCIALES.test(llano(c.temaClave))) return false;
  return !PALABRAS_NO_COMERCIALES.test(llano(c.mensaje));
}

export function destinosMolestia(c: ContextoDestino): string[] {
  const ct = c.contactos || {};
  if (!esComercial(c)) return correos(ct.correo_solicitudes);
  const lista: { correo: string; ciudades?: string[] }[] = Array.isArray(ct.correos_comerciales) ? ct.correos_comerciales : [];
  const ciudad = llano(c.ciudad);
  const deLaCiudad = ciudad ? lista.filter((x) => (x.ciudades || []).some((z) => llano(z) === ciudad)) : [];
  const elegidos = deLaCiudad.length ? deLaCiudad : lista;
  const resultado = [...new Set(elegidos.flatMap((x) => correos(x.correo)))];
  return resultado.length ? resultado : correos(ct.correo_asesores);
}
