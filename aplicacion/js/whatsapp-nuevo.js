// «Escribir a un número»: enviar una plantilla aprobada a alguien que aún no ha chateado.
// El servidor (whatsapp-enviar) es quien impone el seguro: mientras no esté el «Bot nuevo», solo números de prueba.
export function abrirNuevoMensaje({ caja, supabase, empresaId, cfg, escape: esc, toast, alEnviar, alCerrar }) {
  const plantillas = Array.isArray(cfg.plantillas) ? cfg.plantillas : [];
  const soloPruebas = cfg.modo !== 'nuevo';
  const pruebas = Array.isArray(cfg.numeros_prueba) ? cfg.numeros_prueba : [];
  caja.innerHTML = `<form class="wa-nuevo" id="wa-nuevo">
    <h3>Escribir a un número</h3>
    ${soloPruebas ? `<p class="wa-aviso">Modo seguro: mientras no esté activo el «Bot nuevo», solo se puede escribir a tus números de prueba${pruebas.length ? ` (${pruebas.map((n) => '+' + esc(n)).join(', ')})` : ''}.</p>` : ''}
    ${plantillas.length ? `<label>Celular<input name="telefono" inputmode="tel" maxlength="20" required placeholder="300 123 4567" value="${soloPruebas ? esc(pruebas[0] || '') : ''}"></label>
    <label>Nombre (opcional)<input name="nombre" maxlength="80"></label>
    <label>Plantilla<select name="plantilla">${plantillas.map((p, i) => `<option value="${i}">${esc(p.nombre)}</option>`).join('')}</select></label>
    <p class="wa-nuevo-txt" id="wa-nuevo-txt"></p><div id="wa-nuevo-pars"></div>
    <label class="wa-check"><input type="checkbox" name="autorizo" required> Esta persona autorizó que le escribamos por WhatsApp</label>
    <div class="wa-rev-acc"><button type="submit" class="wa-rev-btn">Enviar</button><button type="button" class="wa-rev-btn wa-sec" data-cerrar>Cancelar</button></div>`
    : '<p>Aún no hay plantillas registradas (Ajustes e interruptor → Respuestas y plantillas).</p><div class="wa-rev-acc"><button type="button" class="wa-rev-btn wa-sec" data-cerrar>Cerrar</button></div>'}
  </form>`;
  const f = caja.querySelector('#wa-nuevo');
  f.querySelector('[data-cerrar]').addEventListener('click', () => alCerrar?.());
  if (!plantillas.length) return;
  const pintar = () => {
    const p = plantillas[Number(f.plantilla.value)];
    const n = Math.max(0, ...(String(p.texto || '').match(/\{\{(\d+)\}\}/g) || []).map((x) => Number(x.replace(/\D/g, ''))));
    f.querySelector('#wa-nuevo-txt').textContent = `${p.texto || ''}${p.despues === 'ia' ? '\n(Cuando respondan, sigue la IA.)' : '\n(Cuando respondan, lo atiendes tú.)'}`;
    f.querySelector('#wa-nuevo-pars').innerHTML = Array.from({ length: n }, (_, i) => `<input class="wa-par" required placeholder="Valor de {{${i + 1}}}" aria-label="Valor ${i + 1}">`).join('');
  };
  f.plantilla.addEventListener('change', pintar); pintar();
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const boton = f.querySelector('[type=submit]'); boton.disabled = true;
    const p = plantillas[Number(f.plantilla.value)];
    const { data, error } = await supabase.functions.invoke('whatsapp-enviar', {
      body: {
        nuevo: { empresa_id: empresaId, telefono: f.telefono.value, nombre: f.elements.nombre.value, autorizo: f.autorizo.checked },
        plantilla: { nombre: p.nombre, parametros: [...f.querySelectorAll('.wa-par')].map((i) => i.value.trim()) },
      },
    });
    if (error || data?.ok === false) {
      let motivo = data?.error;
      if (!motivo && error?.context?.json) { try { motivo = (await error.context.json())?.error; } catch { /* sin detalle */ } }
      toast?.(motivo || 'No se pudo enviar.'); boton.disabled = false; return;
    }
    toast?.('Mensaje enviado.');
    await alEnviar?.(data?.conversacion_id);
  });
}
