// Resumen corto de un caso: qué va y a quién le toca actuar («el balón»). Solo calcula y pinta; no guarda nada.
const clip = (s, n) => (String(s || '').length > n ? String(s).slice(0, n - 1) + '…' : String(s || ''));
const dias = (iso, hoy) => Math.max(0, Math.round((Date.parse(hoy) - Date.parse(String(iso).slice(0, 10))) / 86400000));
const DE = { arrendatario: 'del arrendatario', propietario: 'del propietario', proveedor: 'del proveedor', administracion: 'de la administración', solicitante: 'del solicitante', cliente: 'del cliente' };
const TITULO = { nosotros: 'Pendiente de nuestra parte', espera: (p) => `En espera de respuesta ${DE[p] || DE.cliente}` };
const hace = (n) => (n === 0 ? 'hoy' : n === 1 ? 'ayer' : `hace ${n} días`);

/** Casos detectados por correo: el balón lo tiene quien escribió el último correo menos. */
export function balonDetectado(g, hoy, estadoPqr = '') {
  const ult = g.correos[g.correos.length - 1];
  const n = dias(ult.fecha, hoy);
  const cierre = estadoPqr === 'Respondida' ? 'Ya respondimos. Se da por atendida salvo que el cliente vuelva a escribir.' : '';
  if (estadoPqr === 'Respondida' || (g.tipo === 'pqr' && estadoPqr.startsWith('Sin respuesta'))) {
    return { quien: 'nadie', titulo: estadoPqr === 'Respondida' ? 'Sin acciones pendientes' : 'Sin movimiento reciente', resumen: cierre || `Último correo ${hace(n)} y no hay respuesta nuestra registrada. Confirme si se contestó por otro medio.`, ultimo: ult };
  }
  if (ult.direccion === 'entrante') return { quien: 'nosotros', titulo: TITULO.nosotros, resumen: `Nos escribieron ${hace(n)} y falta responder: ${clip(ult.resumen, 140)}`, ultimo: ult };
  return { quien: 'cliente', titulo: TITULO.espera(ult.parte === 'propietario' || ult.parte === 'arrendatario' ? ult.parte : 'cliente'), resumen: `Les escribimos ${hace(n)}; esperamos su respuesta: ${clip(ult.resumen, 140)}`, ultimo: ult };
}

// Caso real: según el estado en que está. 'nosotros' = nos toca; 'cliente' = espera al arrendatario, propietario o proveedor.
const POR_ESTADO = {
  terminacion: {
    inicial: ['nosotros', 'Falta registrar y revisar el aviso de terminación.'],
    aviso_recibido: ['nosotros', 'Recibimos el aviso. Falta enviar la propuesta o confirmar la fecha de entrega.'],
    propuesta_enviada: ['cliente', 'Ya enviamos la propuesta; esperamos la respuesta.', (d) => (String(d.solicitante || '').toLowerCase().startsWith('propiet') ? 'propietario' : 'arrendatario')],
    entrega_programada: ['nosotros', 'Entrega programada: preparar la visita de inspección y el acta.'],
    entregado_sin_acta: ['nosotros', 'El inmueble ya se entregó; falta subir el acta para cerrar.'],
  },
  mantenimiento: {
    inicial: ['nosotros', 'Caso nuevo: falta crearlo en Sedi y pedir cotización.'],
    sin_cotizacion: ['nosotros', 'Falta cotizar la reparación.'],
    pendiente_cotizar: ['nosotros', 'Falta cotizar la reparación.'],
    cotizado: ['cliente', 'Cotización lista; esperamos la aprobación de quien paga.', (d) => (String(d.paga || '').toLowerCase().startsWith('propiet') ? 'propietario' : 'arrendatario')],
    propietario: ['cliente', 'Está con el propietario; esperamos su decisión.', 'propietario'],
    en_ejecucion: ['cliente', 'La reparación está en ejecución por el proveedor.', 'proveedor'],
    en_encuesta: ['cliente', 'Esperamos la encuesta de cierre del cliente.', 'arrendatario'],
  },
  pqr: {
    radicado: ['nosotros', 'Radicada: falta responder.'],
    en_gestion: ['nosotros', 'En gestión: falta enviar la respuesta.'],
    respondido: ['cliente', 'Ya respondimos; esperamos si el cliente vuelve a escribir.', 'solicitante'],
  },
  asamblea: {
    detectada: ['nosotros', 'Falta confirmar la fecha, avisar al propietario y definir quién asiste.'],
    confirmada: ['nosotros', 'Confirmada: falta avisar al propietario y definir quién asiste.'],
    poder_enviado: ['cliente', 'Poder enviado; esperamos que el propietario lo devuelva firmado.', 'propietario'],
  },
};

export function balonCaso(c) {
  if (c.cerrado_en || ['cerrado', 'cerrada', 'finalizada', 'realizada', 'descartado'].includes(c.estado)) return { quien: 'nadie', titulo: 'Caso cerrado · sin acciones pendientes', resumen: 'No hay nada pendiente.' };
  const r = (POR_ESTADO[c.tipo] || {})[c.estado];
  if (!r) return null;
  return { quien: r[0], titulo: r[0] === 'nosotros' ? TITULO.nosotros : TITULO.espera(typeof r[2] === 'function' ? r[2](c.datos || {}) : r[2]), resumen: r[1] };
}

const COL = { nosotros: ['#B3261E', '#FDECEA', '🔴'], cliente: ['#0B6661', '#E3F4F3', '🟢'], nadie: ['#4F5B6C', '#EEF1F5', '⚪'] };
const fechaLarga = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
/** Texto corto de un plazo o recordatorio frente a hoy: «vence en 3 días», «venció hace 2 días». */
export function textoPlazo(iso, hoy, verbo) {
  if (!iso) return '';
  const n = Math.round((Date.parse(iso) - Date.parse(hoy)) / 86400000);
  const cuando = n === 0 ? 'es hoy' : n > 0 ? `en ${n} día${n === 1 ? '' : 's'}` : `hace ${-n} día${n === -1 ? '' : 's'}`;
  return `${verbo === 'plazo' ? (n < 0 ? 'Plazo vencido' : 'Plazo máximo') : (n < 0 ? 'Recordatorio atrasado' : 'Recordar')}: ${fechaLarga(iso)} (${cuando})`;
}
/** extra = { recordatorio, plazo, hoy } (fechas AAAA-MM-DD o vacío). Pinta el resumen y los campos para poner recordatorio y plazo. */
export function htmlBalon(b, escape, extra = null) {
  if (!b) return '';
  const [c, fondo, punto] = COL[b.quien];
  const venc = extra && b.quien !== 'nadie' && ((extra.plazo && extra.plazo < extra.hoy) || (extra.recordatorio && extra.recordatorio <= extra.hoy));
  const lineas = extra && b.quien !== 'nadie' ? [extra.plazo ? textoPlazo(extra.plazo, extra.hoy, 'plazo') : '', extra.recordatorio ? textoPlazo(extra.recordatorio, extra.hoy, 'recordar') : ''].filter(Boolean) : [];
  const form = extra ? `<details style="margin-top:8px"${venc ? ' open' : ''}><summary style="cursor:pointer;font-size:13px;font-weight:600;min-height:32px">⏰ Recordatorio y plazo máximo</summary>
      <form id="balon-form" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:6px">
        <label class="v-field">Recordarme actuar el<input id="balon-rec" class="v-input" type="date" value="${escape(extra.recordatorio || '')}"></label>
        <label class="v-field">Plazo máximo de vencimiento<input id="balon-plazo" class="v-input" type="date" value="${escape(extra.plazo || '')}"></label>
        <button type="submit" class="v-btn v-primary">Guardar</button><span id="balon-msg" class="v-muted" role="status"></span></form></details>` : '';
  return `<section aria-label="Quién debe actuar" style="margin-top:10px;padding:12px 16px;border:1px solid ${c};border-left:8px solid ${c};border-radius:12px;background:${fondo};color:#1A2C45">
    <div style="font-weight:700;font-size:16px;color:${c}"><span aria-hidden="true">${punto}</span> ${escape(b.titulo)}</div>
    <div style="font-size:15px;margin-top:3px">${escape(b.resumen)}</div>
    ${lineas.map((l) => `<div style="font-size:14px;font-weight:600;margin-top:4px;color:${venc ? '#B3261E' : '#1A2C45'}">⏰ ${escape(l)}</div>`).join('')}${form}</section>`;
}
/** Conecta el formulario; guardar({ recordatorio, plazo }) devuelve un mensaje de error o null. */
export function enlazarBalon(el, guardar, repintar) {
  const f = el.querySelector('#balon-form'); if (!f) return;
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const m = await guardar({ recordatorio: el.querySelector('#balon-rec').value, plazo: el.querySelector('#balon-plazo').value });
    if (m) { el.querySelector('#balon-msg').textContent = m; return; }
    repintar();
  };
}
