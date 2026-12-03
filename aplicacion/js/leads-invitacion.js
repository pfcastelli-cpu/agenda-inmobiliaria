// Leads: correo «agenda tu visita» enviado a mano, y marcas de «ya se le envió» / «ya agendó».
const cuando = (iso) => new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
const ultimos10 = (t) => String(t || '').replace(/\D/g, '').slice(-10);
const correo = (e) => String(e || '').trim().toLowerCase();

/** Citas no canceladas creadas desde `desde`, indexadas por correo y celular, para saber quién ya agendó. */
export async function citasPorContacto(supabase, empresaId, desde) {
  const mapa = new Map();
  try {
    const { data, error } = await supabase.from('agenda_citas').select('fecha, hora_inicio, cliente_email, cliente_telefono')
      .eq('empresa_id', empresaId).eq('es_prueba', false).neq('estado', 'cancelada').gte('creado_en', desde).order('fecha', { ascending: false }).limit(1000);
    if (error) return mapa;
    for (const c of data || []) {
      for (const k of [correo(c.cliente_email), ultimos10(c.cliente_telefono)]) if (k.length >= 7 && !mapa.has(k)) mapa.set(k, c);
    }
  } catch { /* sin la marca, el resto de la pantalla sigue */ }
  return mapa;
}

export const citaDelLead = (mapa, l) => mapa.get(correo(l.email)) || mapa.get(ultimos10(l.telefono)) || null;
export const puedeInvitar = (l, inmueble) => l.estado === 'nuevo' && Boolean(l.email) && !l.correo_enviado_en && Boolean(inmueble?.disponible);
export const enlaceAgendar = (origen, inmueble) => (inmueble?.disponible ? `${origen}/inmuebles/${inmueble.numero_inmueble}` : '');

export function marcasInvitacion(l, cita, escape) {
  const m = [];
  if (l.correo_enviado_en) m.push(`<span class="ld-marca ld-marca-ok">✓ Correo para agendar enviado · ${escape(cuando(l.correo_enviado_en))}</span>`);
  else if (l.estado === 'nuevo') m.push('<span class="ld-marca">Correo para agendar: sin enviar</span>');
  if (cita) m.push(`<span class="ld-marca ld-marca-ok">✓ Ya agendó · ${escape(String(cita.fecha).split('-').reverse().join('/'))} ${escape(String(cita.hora_inicio || '').slice(0, 5))}</span>`);
  return m.length ? `<p class="ld-marcas">${m.join(' ')}</p>` : '';
}

const motivoDe = async (data, error) => {
  if (data?.error) return data.error;
  try { return (await error.context.json()).error; } catch { return error?.message; }
};

/** Vista previa y envío del correo con el botón «Agendar mi visita». */
export async function abrirInvitacion({ dialogo, supabase, escape, lead, aviso, alEnviar }) {
  const llamar = (enviar) => supabase.functions.invoke('responder-lead', { body: { lead_id: lead.id, invitar: true, enviar } });
  aviso('Preparando el correo…');
  const previa = await llamar(false);
  if (previa.error || !previa.data?.ok) return aviso((await motivoDe(previa.data, previa.error)) || 'No se pudo preparar el correo.');
  aviso('');
  const p = previa.data;
  dialogo.innerHTML = `<h3>Correo para agendar la visita</h3>
    <p class="v-muted">Para: ${escape(p.destinatario || '')}${p.modo_pruebas ? ' · <strong>modo de pruebas: no le llega al cliente</strong>' : ''}</p>
    <p><strong>${escape(p.asunto)}</strong></p>
    <iframe title="Vista previa del correo" sandbox="allow-same-origin" style="width:100%;height:340px;border:1px solid var(--v-line);border-radius:8px;background:#fff"></iframe>
    <p class="v-muted" data-estado-envio role="status"></p>
    <div class="ld-acciones"><button type="button" class="v-btn v-primary" data-enviar-invitacion>Enviar</button><button type="button" class="v-btn" data-cerrar>Cancelar</button></div>`;
  dialogo.querySelector('iframe').srcdoc = p.html;
  dialogo.querySelector('[data-enviar-invitacion]').addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    const r = await llamar(true);
    if (r.error || !r.data?.ok) { dialogo.querySelector('[data-estado-envio]').textContent = (await motivoDe(r.data, r.error)) || 'No se pudo enviar.'; ev.target.disabled = false; return; }
    dialogo.close();
    if (!r.data.modo_pruebas) { lead.correo_enviado_en = new Date().toISOString(); lead.estado = 'enviado'; alEnviar?.(); }
    aviso(r.data.modo_pruebas ? `Enviado en modo de pruebas a ${r.data.destinatario}. La marca de «enviado» queda cuando el envío sea al cliente.` : 'Correo enviado al cliente.');
  });
  dialogo.showModal();
}
