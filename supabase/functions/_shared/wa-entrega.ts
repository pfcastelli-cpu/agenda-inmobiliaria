type ErrorMeta = { code?: number | string; message?: string; title?: string; error_data?: { details?: string } };

export function motivoEntrega(error: ErrorMeta = {}, plantilla = false) {
  const codigo = String(error.code ?? '');
  const prefijo = /^\d{1,9}$/.test(codigo) ? 'No se entregó (Meta ' + codigo + '). ' : 'No se entregó. ';
  switch (codigo) {
    case '131049': return prefijo + 'Meta limitó la entrega de mensajes de marketing a este número. Evita reenviar ahora. Espera a que el cliente escriba.';
    case '131047': return prefijo + (plantilla
      ? 'Meta indicó que venció el plazo de 24 horas, aunque se usó una plantilla. Revisa su aprobación e idioma antes de reintentar.'
      : 'Pasaron más de 24 horas desde el último mensaje del cliente. Usa una plantilla aprobada.');
    case '131026': return prefijo + 'El destinatario no pudo recibir el mensaje. Verifica el número y su acceso a WhatsApp.';
    default: return prefijo + String(error.error_data?.details || error.message || error.title || 'WhatsApp no informó el motivo.').slice(0, 200);
  }
}

// Los avisos pueden repetirse o llegar fuera de orden.
export function cambioEntrega(actual: string, estado: string, error?: ErrorMeta, plantilla = false) {
  if (actual === 'leido' || actual === 'fallido') return null;
  if (estado === 'read') return { estado_envio: 'leido', error: null };
  if (actual === 'entregado') return null;
  if (estado === 'delivered') return { estado_envio: 'entregado', error: null };
  if (estado === 'failed') return { estado_envio: 'fallido', error: motivoEntrega(error, plantilla) };
  return null;
}
