export function formularioReunion(config) {
  if (typeof config.reunion_lunes !== 'boolean') return '';
  return `<form class="ad-form" id="ad-reunion">
    <h3>Reunión general</h3>
    <label><input type="checkbox" name="activa" ${config.reunion_lunes ? 'checked' : ''}>
    Bloquear los lunes de 9 a 10 a. m. en todas las ciudades, excepto festivos</label>
    <p>Hora de Bogotá. Las citas existentes se conservan. Revisa los cruces antes de activar.</p>
    <button class="ad-primary" type="submit">Guardar reunión</button>
  </form>`;
}

export function conectarReunion(el, config, guardar, aviso) {
  const form = el.querySelector('#ad-reunion');
  if (!form) return;
  form.onsubmit = async event => {
    event.preventDefault();
    const { activa } = form.elements;
    const boton = form.querySelector('button');
    boton.disabled = activa.disabled = true;
    try {
      const resultado = await guardar(config.empresa_id, activa.checked);
      if (resultado !== activa.checked) throw new Error('Sin confirmación');
      config.reunion_lunes = resultado;
      aviso('Configuración de la reunión guardada.');
    } catch {
      activa.checked = config.reunion_lunes;
      aviso('No se pudo confirmar el cambio. Recarga la configuración.', true);
    } finally { boton.disabled = activa.disabled = false; }
  };
}
