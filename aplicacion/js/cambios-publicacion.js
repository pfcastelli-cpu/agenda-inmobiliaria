// Pendientes > «Cambios de publicación»: lo que los propietarios piden cambiar en su anuncio (descripción, habitaciones, fotos…).
// La pantalla solo lee las tablas y llama a las funciones de la base (sql/149): ahí viven las reglas (verificar al propietario,
// aprobar, no avisar con portales sin verificar). El paso a SEDI y a los portales lo hace el robot (docs/ROBOT-SEDI-PUBLICACIONES.md).
import { supabase } from './cliente-supabase.js';
import { ESTADOS, TIPOS, PORTALES, ESTADOS_PORTAL, CERRADOS, semaforo, puedeAvisar, siguientePaso, resumenCambio } from './cambios-publicacion-logica.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SEMAFORO = { verde: '🟢', amarillo: '🟡', rojo: '🔴' };
const CANALES = { whatsapp: 'WhatsApp', correo: 'Correo', formulario: 'Formulario', telefono: 'Llamada', interno: 'Interno' };
const fechaHora = (iso) => (iso ? new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Bogota' }) : '');
let filtro = 'activas';

export async function renderCambios({ el, empresaId, aviso, vigente }) {
  el.innerHTML = '<p class="ad-muted">Cargando solicitudes de cambio…</p>';
  const { data: filas, error } = await supabase
    .from('agenda_cambios_publicacion')
    .select('id, numero_inmueble, canal, tipo_cambio, cambios, texto_agregar, notificar_a, verificado, verificado_metodo, requiere_validacion, auto_aprobada, estado, nota, error, vence_en, propietario_avisado_en, creado_en')
    .eq('empresa_id', empresaId)
    .order('creado_en', { ascending: false })
    .limit(200);
  if (!vigente()) return;
  if (error) { el.innerHTML = `<p class="error">${esc(error.message || 'No se pudieron leer las solicitudes.')}</p>`; return; }
  const cambios = filas || [];
  const ids = cambios.map((c) => c.id);
  const portalesPor = {};
  if (ids.length) {
    const { data: ps } = await supabase.from('agenda_cambios_publicacion_portales').select('cambio_id, portal, codigo, url, estado, detalle').in('cambio_id', ids);
    for (const p of ps || []) (portalesPor[p.cambio_id] ||= []).push(p);
  }
  if (!vigente()) return;

  const activas = cambios.filter((c) => !CERRADOS.includes(c.estado));
  const visibles = filtro === 'todas' ? cambios : filtro === 'cerradas' ? cambios.filter((c) => CERRADOS.includes(c.estado)) : activas;
  const vencidas = activas.filter((c) => semaforo(c) === 'rojo').length;

  const tarjeta = (c) => {
    const portales = portalesPor[c.id] || [];
    const est = ESTADOS[c.estado] || { texto: c.estado, tono: 'neutro' };
    const sem = semaforo(c);
    const pendiente = c.estado === 'recibida' || c.estado === 'por_validar';
    return `<li class="ad-solicitud" data-id="${esc(c.id)}">
      <div class="ad-acceso-info">
        <strong>Inmueble ${esc(c.numero_inmueble)} · ${esc(TIPOS[c.tipo_cambio] || c.tipo_cambio)}</strong>
        <span class="ad-pill">${esc(est.texto)}</span>${sem ? ` <span title="Plazo de atención hasta ${esc(fechaHora(c.vence_en))}">${SEMAFORO[sem]}</span>` : ''}
        <span>${esc(resumenCambio(c))}</span>
        <span class="ad-muted">${esc(CANALES[c.canal] || c.canal)} · ${esc(fechaHora(c.creado_en))} · ${c.verificado ? (c.auto_aprobada ? '✓ Propietario verificado (aprobada sola)' : '✓ Propietario verificado') : '⚠ Sin verificar al propietario'}</span>
        <span class="ad-muted">${esc(siguientePaso(c, portales))}</span>
        ${c.nota ? `<span class="ad-muted">Nota: ${esc(c.nota)}</span>` : ''}
        ${portales.length ? `<span class="ad-muted">${portales.map((p) => `${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(PORTALES[p.portal] || p.portal)}</a>` : esc(PORTALES[p.portal] || p.portal)}: ${esc(ESTADOS_PORTAL[p.estado] || p.estado)}${['pendiente', 'desactualizado', 'error'].includes(p.estado) && !CERRADOS.includes(c.estado) ? ` <button type="button" class="ad-link" data-no-aplica="${esc(p.portal)}">no aplica</button>` : ''}`).join(' · ')}</span>` : ''}
      </div>
      <div class="ad-acciones">
        ${pendiente && !c.verificado ? '<label><input type="checkbox" data-verifique> Verifiqué que es el propietario</label>' : ''}
        ${pendiente ? '<button type="button" class="ad-primary" data-aprobar>Aprobar</button> <button type="button" class="ad-quiet" data-rechazar>Rechazar</button>' : ''}
        ${puedeAvisar(c, portales) ? '<button type="button" class="ad-primary" data-avisar>Avisar ahora (sin esperar)</button>' : ''}
      </div>
    </li>`;
  };

  el.innerHTML = `
    <h3>Cambios de publicación</h3>
    <p class="ad-muted">${activas.length} activa${activas.length === 1 ? '' : 's'}${vencidas ? ` · <strong>${vencidas} vencida${vencidas === 1 ? '' : 's'}</strong>` : ''}. Un cambio solo se aprueba solo si lo pide un contacto registrado del propietario y es de descripción o características; precio, fotos y el resto los valida una persona.</p>
    <div class="ad-filtros">${[['activas', 'Activas'], ['cerradas', 'Cerradas'], ['todas', 'Todas']].map(([v, t]) => `<button type="button" class="ad-quiet" data-filtro="${v}" aria-pressed="${filtro === v}">${t}</button>`).join(' ')}</div>
    <ul class="ad-lista">${visibles.map(tarjeta).join('') || '<li class="ad-muted">No hay solicitudes en esta vista.</li>'}</ul>
    <details class="ad-form"><summary>Registrar una solicitud (llamada, mensaje, correo)</summary>
      <form id="cp-nueva">
        <label>Inmueble Nº <input name="numero" type="number" min="1" required></label>
        <label>Qué piden <select name="tipo">${Object.entries(TIPOS).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
        <label>Por dónde llegó <select name="canal">${Object.entries(CANALES).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
        <label>Texto a agregar a la descripción <textarea name="texto" rows="2" maxlength="600"></textarea></label>
        <label>Habitaciones (antes → después) <input name="hab_antes" type="number" min="0" style="width:4em"> → <input name="hab_despues" type="number" min="0" style="width:4em"></label>
        <label>Contacto de quien escribió <select name="ctipo"><option value="correo">Correo</option><option value="celular">Celular</option></select> <input name="cvalor" placeholder="Para comprobar que es el propietario (no se guarda en claro)"></label>
        <label>Correo para avisarle al terminar <input name="notificar" type="email" placeholder="Si es distinto al contacto"></label>
        <button class="ad-primary" type="submit">Registrar</button>
      </form>
    </details>
    <details class="ad-form"><summary>Registrar un contacto autorizado del propietario</summary>
      <form id="cp-contacto">
        <label>Inmueble Nº <input name="numero" type="number" min="1" required></label>
        <label>Tipo <select name="tipo"><option value="correo">Correo</option><option value="celular">Celular</option></select></label>
        <label>Valor <input name="valor" required></label>
        <p class="ad-muted">Se guarda solo una huella (no se puede leer de vuelta). Úsalo solo con datos que el propietario autorizó para este fin.</p>
        <button class="ad-primary" type="submit">Guardar contacto</button>
      </form>
    </details>`;

  const recargar = () => renderCambios({ el, empresaId, aviso, vigente });
  const hacer = async (boton, tarea, ok) => {
    boton.disabled = true;
    try { await tarea(); aviso(ok); await recargar(); } catch (e) { boton.disabled = false; aviso(e?.message || 'No se pudo completar la acción.', true); }
  };
  const rpc = async (nombre, args) => { const { data, error: e } = await supabase.rpc(nombre, args); if (e) throw new Error(e.message); return data; };

  el.querySelectorAll('[data-filtro]').forEach((b) => { b.onclick = () => { filtro = b.dataset.filtro; recargar(); }; });
  el.querySelectorAll('.ad-solicitud').forEach((li) => {
    const id = li.dataset.id;
    const decidir = (aprobar) => (b) => {
      const nota = aprobar ? '' : window.prompt('Motivo del rechazo (queda en el historial):', '');
      if (!aprobar && nota === null) return;
      hacer(b, () => rpc('agenda_cambio_decidir', { p_id: id, p_aprobar: aprobar, p_nota: nota || null, p_verificado_manual: !!li.querySelector('[data-verifique]')?.checked }), aprobar ? 'Solicitud aprobada.' : 'Solicitud rechazada.');
    };
    li.querySelector('[data-aprobar]')?.addEventListener('click', (e) => decidir(true)(e.currentTarget));
    li.querySelector('[data-rechazar]')?.addEventListener('click', (e) => decidir(false)(e.currentTarget));
    li.querySelector('[data-avisar]')?.addEventListener('click', (e) => hacer(e.currentTarget, async () => {
      const { data, error: err } = await supabase.functions.invoke('avisar-cambio-publicacion', { body: { cambio_id: id } });
      if (err) throw new Error('No se pudo enviar el aviso. Inténtalo de nuevo.');
      if (!data?.ok) throw new Error(data?.error || 'No se pudo avisar al propietario.');
    }, 'Aviso enviado al propietario.'));
    li.querySelectorAll('[data-no-aplica]').forEach((b) => b.addEventListener('click', () => {
      const motivo = window.prompt('¿Por qué no aplica este portal? (obligatorio)', '');
      if (!motivo || !motivo.trim()) return;
      hacer(b, () => rpc('agenda_cambio_portal', { p_id: id, p_portal: b.dataset.noAplica, p_estado: 'no_aplica', p_detalle: motivo.trim() }), 'Portal marcado como «no aplica».');
    }));
  });

  el.querySelector('#cp-nueva').onsubmit = (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget.elements;
    const cambios = {};
    if (f.hab_despues.value !== '') cambios.habitaciones = { antes: f.hab_antes.value === '' ? null : Number(f.hab_antes.value), despues: Number(f.hab_despues.value) };
    hacer(ev.currentTarget.querySelector('button'), () => rpc('agenda_cambio_crear', {
      p_empresa_id: empresaId, p_numero: Number(f.numero.value), p_canal: f.canal.value, p_tipo: f.tipo.value, p_cambios: cambios,
      p_texto_agregar: f.texto.value || null, p_texto_original: null,
      p_contacto_tipo: f.cvalor.value ? f.ctipo.value : null, p_contacto_valor: f.cvalor.value || null,
      p_notificar_a: f.notificar.value || (f.cvalor.value && f.ctipo.value === 'correo' ? f.cvalor.value : null),
    }), 'Solicitud registrada.');
  };
  el.querySelector('#cp-contacto').onsubmit = (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget.elements;
    hacer(ev.currentTarget.querySelector('button'), () => rpc('agenda_propietario_contacto_guardar', { p_empresa_id: empresaId, p_numero: Number(f.numero.value), p_tipo: f.tipo.value, p_valor: f.valor.value }), 'Contacto guardado.');
  };
}
