export function estadoEntrega(m) {
  if (m.estado_envio === 'fallido') {
    const antiguo = m.tipo === 'template' && m.error?.startsWith('No se entregó: pasaron más de 24 horas');
    return { etiqueta: 'No entregado', error: antiguo
      ? 'Se usó una plantilla. El registro anterior no conservó el código de Meta para identificar la causa.'
      : m.error };
  }
  if (m.estado_envio === 'leido') return { etiqueta: 'Leído' };
  if (m.estado_envio === 'entregado') return { etiqueta: 'Entregado' };
  return { etiqueta: m.estado_envio === 'enviado' ? 'Enviado · entrega sin confirmar' : '' };
}
