// Lógica pura (sin pantalla ni red) de «Cambios de publicación»: etiquetas, semáforo de vencimiento y qué sigue.
// La regla de fondo vive en la base (sql/149): aquí solo se muestra y se guía a la persona.

export const ESTADOS = {
  recibida: { texto: 'Por verificar', tono: 'aviso', quien: 'persona' },
  por_validar: { texto: 'Por validar', tono: 'aviso', quien: 'persona' },
  aprobada: { texto: 'Aprobada, falta pasarla a SEDI', tono: 'info', quien: 'robot' },
  en_proceso: { texto: 'En SEDI', tono: 'info', quien: 'robot' },
  guardada_en_sedi: { texto: 'Guardada en SEDI, falta publicar', tono: 'info', quien: 'robot' },
  esperando_portales: { texto: 'Esperando portales', tono: 'info', quien: 'robot' },
  verificada: { texto: 'Portales verificados', tono: 'ok', quien: 'persona' },
  notificada: { texto: 'Propietario avisado', tono: 'ok', quien: null },
  rechazada: { texto: 'Rechazada', tono: 'neutro', quien: null },
  error: { texto: 'Con error', tono: 'error', quien: 'persona' },
};

export const TIPOS = {
  descripcion: 'Descripción',
  caracteristicas: 'Características',
  precio: 'Precio',
  fotos: 'Fotos',
  estado_publicacion: 'Estado de la publicación',
  otro: 'Otro',
};

export const PORTALES = { patrimonios: 'Patrimonios', fincaraiz: 'Finca Raíz', metrocuadrado: 'Metrocuadrado', ciencuadras: 'Ciencuadras', mercadolibre: 'Mercado Libre' };
export const ESTADOS_PORTAL = { pendiente: 'Pendiente', verificado: 'Verificado', desactualizado: 'Sin actualizar', no_aplica: 'No aplica', error: 'Con error' };

/** Estados que ya no requieren atención de nadie. */
export const CERRADOS = ['notificada', 'rechazada'];

/** Semáforo de atención: verde dentro del plazo, amarillo en la última hora, rojo vencido. Los cerrados no tienen semáforo. */
export function semaforo(cambio, ahora = new Date()) {
  if (!cambio || CERRADOS.includes(cambio.estado)) return null;
  const vence = new Date(cambio.vence_en).getTime();
  if (!Number.isFinite(vence)) return null;
  const resta = vence - ahora.getTime();
  if (resta <= 0) return 'rojo';
  return resta <= 3600000 ? 'amarillo' : 'verde';
}

/** ¿Se puede avisar al propietario? Con al menos un anuncio verificado, el resto verificado o «no aplica» con motivo, y el aviso aún no enviado. */
export function puedeAvisar(cambio, portales) {
  if (!cambio || cambio.estado !== 'verificada' || cambio.propietario_avisado_en) return false;
  if (!cambio.notificar_a) return false;
  return (portales || []).some((p) => p.estado === 'verificado') && (portales || []).every((p) => p.estado === 'verificado' || p.estado === 'no_aplica');
}

/** Portales que impiden avisar. */
export function portalesPendientes(portales) {
  return (portales || []).filter((p) => !['verificado', 'no_aplica'].includes(p.estado));
}

/** Frase corta con lo que sigue, para la fila. */
export function siguientePaso(cambio, portales) {
  if (!cambio) return '';
  switch (cambio.estado) {
    case 'recibida': return 'Confirma que quien escribe es el propietario y decide.';
    case 'por_validar': return 'Revisa el cambio y apruébalo o recházalo.';
    case 'aprobada': case 'en_proceso': return 'El robot (o la persona asignada) lo pasa a SEDI.';
    case 'guardada_en_sedi': return 'Falta publicar en los portales.';
    case 'esperando_portales': {
      const n = portalesPendientes(portales).length;
      return n ? `Faltan ${n} portal${n === 1 ? '' : 'es'} por verificar.` : 'Falta cerrar la verificación.';
    }
    case 'verificada': return puedeAvisar(cambio, portales) ? 'Avisa al propietario.' : cambio.propietario_avisado_en ? 'Propietario avisado.' : 'Falta el correo del propietario para avisarle.';
    case 'error': return cambio.error ? `Revisar: ${cambio.error}` : 'Revisar el error y reintentar.';
    default: return '';
  }
}

/** Resumen legible de lo pedido (sin datos personales). */
export function resumenCambio(cambio) {
  const partes = [];
  for (const [campo, v] of Object.entries(cambio.cambios || {})) {
    partes.push(v && typeof v === 'object' && 'despues' in v ? `${campo}: ${v.antes ?? '—'} → ${v.despues}` : `${campo}: ${v}`);
  }
  if (cambio.texto_agregar) partes.push(`Agregar a la descripción: «${cambio.texto_agregar}»`);
  return partes.join(' · ') || TIPOS[cambio.tipo_cambio] || cambio.tipo_cambio;
}
