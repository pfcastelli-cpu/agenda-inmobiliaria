// Panel «Conectados»: quién tiene la plataforma abierta, quién puede contestar y mi interruptor «Disponible» (sql/136).
// Si el SQL 136 aún no está aplicado, se muestra la lista como antes, sin interruptor.
export function pintarConectados({ panel, contador, lista, esc }) {
  const conInterruptor = lista.some((u) => 'disponible' in u);
  const disponibles = lista.filter((u) => u.disponible !== false && u.puede_responder !== false);
  if (contador) contador.textContent = conInterruptor ? `Disponibles (${disponibles.length})` : `Conectados (${lista.length})`;
  if (!panel) return;
  const estado = (u) => (u.puede_responder === false ? 'solo puede ver' : u.disponible === false ? 'no disponible' : 'disponible');
  const yo = lista.find((u) => u.soy_yo);
  const filas = lista.map((u) => `<li><span class="wa-punto${estado(u) === 'disponible' ? '' : ' wa-punto-off'}"></span>${esc(u.nombre)}${u.soy_yo ? ' (tú)' : ''}${conInterruptor ? ` <small>· ${estado(u)}</small>` : ''}</li>`).join('');
  panel.innerHTML = `${conInterruptor && yo && yo.puede_responder !== false ? `<label class="wa-disp"><input type="checkbox" id="wa-disp" ${yo.disponible ? 'checked' : ''}> Estoy disponible para contestar</label>` : ''}
    ${lista.length ? `<b>Conectados ahora</b><ul>${filas}</ul>` : '<b>Nadie conectado</b>'}
    <small>${disponibles.length ? 'Cuando un cliente necesite a una persona, la IA le dirá que le escriben por este chat.' : 'Nadie disponible: cuando un cliente necesite a una persona, se le dará el WhatsApp configurado para su ciudad.'}</small>`;
}

export function activarConectados({ supabase, empresaId, raiz, escape, toast }) {
  const boton = raiz.querySelector('#wa-conect-btn'); const panel = raiz.querySelector('#wa-conect-panel');
  const cargar = async () => {
    const { data } = await supabase.rpc('agenda_wa_conectados', { p_empresa_id: empresaId });
    pintarConectados({ panel, contador: raiz.querySelector('#wa-conect-n'), lista: Array.isArray(data) ? data : [], esc: escape });
  };
  boton?.addEventListener('click', async () => { const abrir = panel.hidden; panel.hidden = !abrir; boton.setAttribute('aria-expanded', String(abrir)); if (abrir) await cargar(); });
  panel?.addEventListener('change', async (ev) => {
    if (ev.target.id !== 'wa-disp') return;
    const { error } = await supabase.rpc('agenda_wa_set_disponible', { p_empresa_id: empresaId, p_disponible: ev.target.checked });
    toast?.(error ? 'No se pudo cambiar tu disponibilidad.' : ev.target.checked ? 'Quedaste disponible para contestar.' : 'Quedaste como no disponible.');
    await cargar();
  });
  cargar();
  return cargar;
}
