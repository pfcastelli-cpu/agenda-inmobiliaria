// Pestaña "Pendientes": tareas con dueño y fecha límite + carga de los Excel de los portales.
// Quién ve qué lo decide la base de datos (RLS, sql/008); aquí solo se pinta lo que llega.
// Los pendientes que salen de los portales NO se cierran a mano: los cierra el sistema cuando el
// siguiente Excel ya no muestra el problema.
import { leerExcelPortal, compararPortal, disponiblesSinCodigo, PORTALES } from './portales-logica.js';
import { montarVistaMeses, hoyBogota, diasEntre, fechaLarga } from './vista-meses.js';
import { montarLocativas, reiniciarLocativas } from './locativas.js';

const TIPOS = {
  publicar: 'Publicar', despublicar: 'Despublicar', revisar_codigo: 'Publicación sin código en Sedi', revisar_precio: 'Precio distinto',
  asamblea: 'Asamblea', terminacion: 'Terminación', entrega: 'Entrega', respuesta: 'Responder', otro: 'Otro',
};
const ESTADOS = { abierto: 'Abierto', en_proceso: 'En proceso', cerrado: 'Resuelto', descartado: 'Descartado' };
// Cada cuántos días hay que volver a cargar los Excel antes de avisar que están viejos.
const DIAS_MAX_SIN_CARGA = 8;

const TOPE_FILAS = 1500;
const filtrosVacios = () => ({ texto: '', mes: '', anio: '', ciudad: '', inmueble: '', inmuebleTexto: '', inmuebleLibre: '' });
const ui = { sub: 'lista', ver: 'abiertos', tipo: 'all', filtros: filtrosVacios(), cargas: {}, analisis: {}, inmuebles: null, mensaje: '' };

const dinero = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CO');
const nombrePortal = (p) => PORTALES[p]?.nombre || p || '';

/* Lo que se sube en Portales se recuerda en este navegador (por empresa): así no se pierde al cambiar de
   pestaña, recargar la página o volver a entrar. Los pendientes en sí viven en la base de datos. */
const llaveLocal = (ctx) => `pendientes_portales_${ctx.empresaId}`;
function guardarLocal(ctx) {
  try { localStorage.setItem(llaveLocal(ctx), JSON.stringify(ui.analisis)); } catch { /* sin almacenamiento: no pasa nada */ }
}
function leerLocal(ctx) {
  if (Object.keys(ui.analisis).length) return;
  try {
    const t = localStorage.getItem(llaveLocal(ctx));
    if (t) ui.analisis = JSON.parse(t) || {};
  } catch { ui.analisis = {}; }
}

export function reiniciarPendientes() {
  reiniciarLocativas();
  Object.assign(ui, { sub: 'lista', ver: 'abiertos', tipo: 'all', filtros: filtrosVacios(), cargas: {}, analisis: {}, inmuebles: null, mensaje: '' });
}

/** Abre la lista ya filtrada por un tipo (el acceso directo «Asambleas» usa 'asamblea'; «Pendientes» usa 'all'). */
export function fijarTipoPendientes(tipo) {
  if (ui.tipo !== tipo) { ui.tipo = tipo; ui.sub = 'lista'; }
}

export async function renderPendientes(ctx) {
  const { el, rol } = ctx;
  const gestiona = rol === 'administrador' || rol === 'coordinador';
  if (!gestiona && ui.sub === 'portales') ui.sub = 'lista';
  leerLocal(ctx);
  el.innerHTML = '<p class="v-muted">Cargando pendientes…</p>';
  if (ui.sub === 'lista') await pintarLista(ctx, gestiona);
  else if (ui.sub === 'locativas') await pintarLocativas(ctx, gestiona);
  else await pintarPortales(ctx);
}

function cabecera(ctx, gestiona) {
  const { icon } = ctx;
  return `<div class="v-top"><div><div class="v-eyebrow">Seguimiento</div><h2>${ui.tipo === 'asamblea' ? 'Asambleas' : 'Por atender'}</h2></div></div>
    <div style="margin-top:6px;display:inline-flex;border:1px solid var(--v-line);border-radius:10px;overflow:hidden">
      <button type="button" class="v-btn ${ui.sub === 'lista' ? 'v-primary' : 'v-quiet'}" style="border-radius:0" data-pend-sub="lista">${icon('list-checks')}Lista</button>
      <button type="button" class="v-btn ${ui.sub === 'locativas' ? 'v-primary' : 'v-quiet'}" style="border-radius:0" data-pend-sub="locativas">${icon('wrench')}Locativas y PQR</button>
      ${gestiona ? `<button type="button" class="v-btn ${ui.sub === 'portales' ? 'v-primary' : 'v-quiet'}" style="border-radius:0" data-pend-sub="portales">${icon('upload')}Portales</button>` : ''}
    </div>`;
}

function enlazarSub(ctx) {
  ctx.el.querySelectorAll('[data-pend-sub]').forEach((b) => {
    b.onclick = () => { ui.sub = b.dataset.pendSub; ui.mensaje = ''; renderPendientes(ctx).then(ctx.refreshIcons); };
  });
}

/* Junta lo que es el mismo problema en varios portales (p. ej. "Publicar 391" en los tres). */
function agrupar(filas) {
  const mapa = new Map();
  for (const f of filas) {
    const k = f.numero_inmueble != null ? `${f.tipo}:${f.numero_inmueble}` : `solo:${f.id || f.clave}`;
    if (!mapa.has(k)) mapa.set(k, { k, tipo: f.tipo, numero: f.numero_inmueble, filas: [] });
    mapa.get(k).filas.push(f);
  }
  return [...mapa.values()];
}

/* Texto de lo que pasa en cada portal del grupo, en lenguaje corriente. */
function lineasGrupo(g, escape) {
  const f0 = g.filas[0];
  const d0 = f0.datos || {};
  const dir = d0.direccion ? ` · ${escape(d0.direccion)}` : '';
  if (g.tipo === 'publicar') return `<p style="margin:6px 0 0;font-size:13.5px">En Sedi está <strong>${escape(d0.estado_crm || '')}</strong> y tiene código de portal, pero no aparece activo en el portal.${dir}</p>`;
  if (g.tipo === 'despublicar') return `<p style="margin:6px 0 0;font-size:13.5px">En Sedi está <strong>${escape(d0.estado_crm || 'sin estado')}</strong> pero sigue publicado.${dir}</p>`;
  if (g.tipo === 'revisar_precio') {
    return `<p style="margin:6px 0 0;font-size:13.5px">Sedi: <strong>${dinero(d0.precio_sedi)}</strong> · ${g.filas.map((f) => `${escape(nombrePortal(f.portal))}: <strong>${dinero((f.datos || {}).precio_portal)}</strong>`).join(' · ')}${dir}</p>`;
  }
  if (g.tipo === 'revisar_codigo') return `<p style="margin:6px 0 0;font-size:13.5px">Código <strong>${escape(d0.codigo || '')}</strong> activo en ${escape(nombrePortal(f0.portal))}; ningún inmueble de Sedi lo tiene. O se baja del portal o falta registrar el código en Sedi.${d0.referencia ? `<br><span class="v-muted">${escape(d0.referencia)}</span>` : ''}</p>`;
  return `<p style="margin:6px 0 0;font-size:13.5px">${escape(f0.detalle)}</p>`;
}

/* ------------------------------ Locativas y PQR ------------------------------ */

async function pintarLocativas(ctx, gestiona) {
  const { el, supabase, empresaId, escape, refreshIcons } = ctx;
  let inmuebles = [];
  try { inmuebles = await cargarInmuebles(ctx); } catch { /* sin inventario no se puede elegir inmueble */ }
  el.innerHTML = `${cabecera(ctx, gestiona)}<p class="v-note" style="margin-top:12px">Lo que le falta arreglar a un inmueble y las PQR. Es independiente de las entregas: aquí se anota por número de inmueble, esté o no por entregarse.</p><div id="loc-raiz"></div>`;
  enlazarSub(ctx);
  await montarLocativas(el.querySelector('#loc-raiz'), { supabase, empresaId, escape, inmuebles, recargar: () => renderPendientes(ctx).then(refreshIcons) });
}

/* ---------------------------------- Lista ---------------------------------- */

const abiertoF = (f) => ['abierto', 'en_proceso'].includes(f.estado);
const grupoAbierto = (g) => g.filas.some(abiertoF);
/* Fecha que ordena la tarjeta: la del evento (entrega, asamblea) o el límite; entre las abiertas, la más próxima. */
const grupoFecha = (g) => {
  const abiertas = g.filas.filter(abiertoF).map((f) => f.fecha_limite).filter(Boolean).sort();
  if (abiertas.length) return abiertas[0];
  return g.filas.map((f) => f.fecha_limite).filter(Boolean).sort().pop() || null;
};
const PLURAL = { terminacion: ['terminación', 'terminaciones'], entrega: ['entrega', 'entregas'], asamblea: ['asamblea', 'asambleas'], publicar: ['por publicar', 'por publicar'], despublicar: ['por despublicar', 'por despublicar'], revisar_precio: ['precio por revisar', 'precios por revisar'], revisar_codigo: ['código por revisar', 'códigos por revisar'], respuesta: ['por responder', 'por responder'], otro: ['otro', 'otros'] };
const resumenMes = (grupo) => {
  const n = {};
  for (const g of grupo.items) if (grupoAbierto(g)) n[g.tipo] = (n[g.tipo] || 0) + 1;
  return Object.entries(n).map(([t, c]) => `${c} ${(PLURAL[t] || [t, t])[c === 1 ? 0 : 1]}`).join(' · ');
};
const BOTON_PROCESO = { asamblea: 'Poderes enviados', terminacion: 'Ya lo estoy gestionando', entrega: 'Ya lo estoy gestionando' };
const BOTON_CERRAR = { asamblea: 'Asistí / ya se atendió', terminacion: 'Terminación resuelta', entrega: 'Inmueble recibido' };
const DE_CORREO = ['asamblea', 'terminacion', 'entrega'];

async function pintarLista(ctx, gestiona) {
  const { el, supabase, empresaId, escape, refreshIcons } = ctx;
  const { data, error } = await supabase.from('agenda_pendientes').select('*').eq('empresa_id', empresaId)
    .order('fecha_limite', { ascending: true, nullsFirst: false }).limit(TOPE_FILAS);
  const todas = data || [];
  if (gestiona) await cargarCargas(ctx);
  let inmuebles = [];
  try { inmuebles = await cargarInmuebles(ctx); } catch { /* sin inventario: las tarjetas muestran solo el número */ }
  const direccion = new Map(inmuebles.map((i) => [i.numero_inmueble, i.direccion || '']));
  const ciudadDe = new Map(inmuebles.map((i) => [i.numero_inmueble, i.ciudad || '']));
  const ciudades = [...new Set(inmuebles.map((i) => i.ciudad).filter(Boolean))].sort();

  // Por confirmar: lo que la IA no leyó con seguridad. Solo administración y coordinación lo revisan; no se mezcla con lo demás.
  const porConfirmar = (f) => f.datos && (f.datos.por_confirmar === true || f.datos.por_confirmar === 'true');
  const grupos = agrupar(todas.filter((f) => ((gestiona && ui.ver === 'por_confirmar') ? porConfirmar(f) : !porConfirmar(f))));
  const nPorConfirmar = gestiona ? agrupar(todas.filter((f) => porConfirmar(f) && abiertoF(f))).length : 0;

  const pasa = (g) => {
    if (ui.tipo !== 'all' && g.tipo !== ui.tipo) return false;
    if (ui.ver === 'abiertos' || ui.ver === 'por_confirmar') return grupoAbierto(g);
    if (ui.ver === 'cerrado') return !grupoAbierto(g) && g.filas[0].estado === 'cerrado';
    if (ui.ver === 'descartado') return !grupoAbierto(g) && g.filas[0].estado === 'descartado';
    return true;
  };
  const items = grupos.filter(pasa);
  const conInmueble = new Map();
  for (const g of grupos) if (g.numero != null) conInmueble.set(g.numero, { numero_inmueble: g.numero, direccion: direccion.get(g.numero) || '' });

  const sel = (v, t) => `<option value="${v}" ${ui.ver === v ? 'selected' : ''}>${t}</option>`;
  const extraHtml = `<label class="vm-campo">Ver<select id="pend-ver" class="v-input">
      ${sel('abiertos', 'Por atender')}${sel('cerrado', 'Resueltos')}${sel('descartado', 'No aplican')}${sel('todos', 'Todos')}
      ${gestiona ? sel('por_confirmar', `Por confirmar (${nPorConfirmar})`) : ''}</select></label>
    <label class="vm-campo">Tipo<select id="pend-tipo" class="v-input"><option value="all">Todos</option>
      ${Object.entries(TIPOS).map(([v, t]) => `<option value="${v}" ${ui.tipo === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;

  el.innerHTML = `${cabecera(ctx, gestiona)}
    ${resumenLista(ctx, todas.filter((f) => !porConfirmar(f)), gestiona)}
    ${todas.length >= TOPE_FILAS ? `<p class="v-error" role="alert" style="margin-top:12px">Hay más de ${TOPE_FILAS} pendientes: solo se muestran los primeros. Cierra o descarta los viejos.</p>` : ''}
    ${error ? `<div class="v-error" role="alert" style="margin-top:12px">${escape(error.message)}</div>` : ''}
    ${ui.mensaje ? `<p class="v-note" role="status" style="margin-top:12px">${escape(ui.mensaje)}</p>` : ''}
    ${gestiona && ui.ver === 'por_confirmar' ? '<p class="v-note" style="margin-top:12px">Estos correos la IA no los leyó con seguridad (o falta la fecha). Revisa cada uno: si es real, completa los datos con el asesor; si no, «No aplica».</p>' : ''}
    <div id="pend-vista"></div>`;

  montarVistaMeses(el.querySelector('#pend-vista'), {
    items, estado: ui.filtros, escape, extraHtml, resumenGrupo: resumenMes,
    inmuebles: [...conInmueble.values()], ciudades, getCiudad: (g) => ciudadDe.get(g.numero) || '',
    getFecha: grupoFecha, abierto: grupoAbierto, getInmueble: (g) => g.numero,
    getTexto: (g) => {
      const f0 = g.filas[0]; const d = f0.datos || {};
      return [f0.titulo, f0.detalle, f0.responsable_nombre, TIPOS[g.tipo], direccion.get(g.numero) || '', ciudadDe.get(g.numero) || '', d.copropiedad, d.contrato, d.propietarios, d.direccion, d.codigo].filter(Boolean).join(' ');
    },
    renderTarjeta: (g, info) => tarjeta(ctx, g, info.hoy, gestiona, direccion, ciudadDe),
    vacio: ui.ver === 'abiertos' ? 'No hay nada pendiente con estos filtros. Buen trabajo.' : 'No hay pendientes con estos filtros.',
    alRepintar: (cont) => {
      cont.querySelectorAll('[data-pend-accion]').forEach((b) => {
        b.onclick = () => {
          accionPendiente(ctx, b.dataset.ids.split(','), b.dataset.pendAccion);
        };
      });
    },
    enlazarExtra: (_pintar, raiz) => {
      raiz.querySelector('#pend-ver').onchange = (e) => { ui.ver = e.target.value; renderPendientes(ctx).then(refreshIcons); };
      raiz.querySelector('#pend-tipo').onchange = (e) => { ui.tipo = e.target.value; renderPendientes(ctx).then(refreshIcons); };
    },
  });
  enlazarSub(ctx);
}

/* Resumen de una mirada: cuántos inmuebles hay por corregir y de qué tipo, y qué tan frescos están los Excel. */
const ORDEN_TIPOS = ['despublicar', 'publicar', 'revisar_precio', 'revisar_codigo', 'respuesta', 'terminacion', 'entrega', 'asamblea', 'otro'];

function resumenLista(ctx, filas, gestiona) {
  const { escape } = ctx;
  const abiertas = filas.filter(abiertoF);
  if (!abiertas.length) return '';
  const grupos = agrupar(abiertas);
  const conteo = {};
  for (const g of grupos) conteo[g.tipo] = (conteo[g.tipo] || 0) + 1;
  const hoy = hoyBogota();
  const vencidos = grupos.filter((g) => { const f = grupoFecha(g); return f && f < hoy; }).length;
  const chips = ORDEN_TIPOS.filter((t) => conteo[t]).map((t) =>
    `<span class="vm-etiqueta" style="font-size:13px;padding:3px 10px"><strong>${conteo[t]}</strong> ${escape(TIPOS[t] || t)}</span>`).join('');
  const frescura = gestiona ? Object.entries(PORTALES).map(([k, p]) => {
    const c = ui.cargas[k];
    if (!c) return `${p.nombre}: sin cargar`;
    const dias = diasEntre(c.cargado_en.slice(0, 10), hoy);
    return `${p.nombre}: hace ${dias} día(s)${dias > DIAS_MAX_SIN_CARGA ? ' ⚠️' : ''}`;
  }).join(' · ') : '';
  return `<div style="margin-top:14px;padding:12px 14px;border:1px solid var(--v-line);border-radius:12px">
    <p style="margin:0 0 8px;font-weight:600">${grupos.length} por atender${vencidos ? ` · <span style="color:var(--v-red)">⚠ ${vencidos} vencido(s)</span>` : ''}</p>
    <div>${chips}</div>
    ${frescura ? `<p class="v-muted" style="margin:6px 0 0;font-size:12.5px">Último Excel — ${escape(frescura)}. Los pendientes de portales se re-evalúan solos cada madrugada con los datos de Sedi; al subir un Excel nuevo se actualizan al instante.</p>` : ''}
  </div>`;
}

function textoPlazo(limite, hoy) {
  if (!limite) return '';
  const d = diasEntre(hoy, limite);
  if (d < 0) return `Vencido hace ${-d} día(s)`;
  if (d === 0) return 'Es hoy';
  return d === 1 ? 'Es mañana' : `Faltan ${d} días`;
}

/* Cuerpo propio de cada tipo: lo que el asesor necesita para actuar, sin ruido técnico. */
function cuerpoCorreo(g, escape, hoy, direccion) {
  const f0 = g.filas[0]; const d = f0.datos || {};
  const dir = direccion.get(g.numero) || d.direccion || '';
  const dato = (t, v) => (v ? `<div><dt>${t}</dt><dd>${escape(v)}</dd></div>` : '');
  const limite = grupoFecha(g);
  if (g.tipo === 'asamblea') {
    const pod = String(d.fecha_limite_poderes || '');
    const lim = /^\d{4}-\d{2}-\d{2}/.test(pod) ? `${fechaLarga(pod.slice(0, 10))} · ${textoPlazo(pod.slice(0, 10), hoy).toLowerCase()}` : pod;
    const enlaces = [d.drive_pdf && ['Convocatoria (PDF)', d.drive_pdf], d.drive_correo && ['Correo original', d.drive_correo]].filter(Boolean)
      .filter(([, u]) => /^https:\/\//.test(u)).map(([t, u]) => `<a href="${escape(u)}" target="_blank" rel="noopener noreferrer">${t}</a>`).join(' · ');
    return `<dl class="vm-datos">${dato('Asamblea', limite ? `${fechaLarga(limite)}${d.hora ? ' · ' + d.hora : ''}` : 'Sin fecha confirmada')}${dato('Poderes hasta', lim)}${dato('Conjunto', d.copropiedad)}${dato('Inmueble', g.numero != null ? `${g.numero}${dir ? ' · ' + dir : ''}` : '')}${dato('Propietario(s)', d.propietarios)}${dato('Modalidad / lugar', [d.modalidad, d.lugar].filter(Boolean).join(' · '))}</dl>${enlaces ? `<p style="margin:6px 0 0;font-size:13.5px">${enlaces}</p>` : ''}`;
  }
  const etq = d.clasificacion ? `<span class="vm-etiqueta" data-k="${escape(d.clasificacion)}">${escape(d.clasificacion)}</span>` : '';
  const verbo = g.tipo === 'entrega' ? 'Recibir' : 'Terminación';
  const largo = (v) => (v ? fechaLarga(String(v).slice(0, 10), false) : '');
  return `<p style="margin:6px 0 0;font-size:14px">${etq}<strong>${verbo}${g.numero != null ? ` inmueble ${g.numero}` : ''}</strong>${dir ? ` · ${escape(dir)}` : ''}</p>
    <dl class="vm-datos">${dato('Fecha de entrega', limite ? fechaLarga(limite) : 'Sin fecha confirmada')}${dato('Contrato', d.contrato)}${dato('Vence el contrato', largo(d.fecha_vencimiento_contrato))}${dato('Aviso dado', largo(d.fecha_aviso))}</dl>
    ${f0.detalle ? `<p class="v-muted" style="margin:4px 0 0;font-size:13px">${escape(f0.detalle)}</p>` : ''}`;
}

function tarjeta(ctx, g, hoy, gestiona, direccion, ciudadDe) {
  const { escape } = ctx;
  const f0 = g.filas[0];
  const abierto = grupoAbierto(g);
  const limite = grupoFecha(g);
  const vencido = abierto && limite && limite < hoy;
  const est = !abierto ? (f0.estado === 'cerrado' ? 'resuelto' : 'descartado') : vencido ? 'vencido' : 'abierto';
  const delSistema = g.filas.every((f) => f.origen === 'portales');
  const deCorreo = DE_CORREO.includes(g.tipo);
  const ids = g.filas.map((f) => f.id).join(',');
  const todasEnProceso = abierto && g.filas.filter(abiertoF).every((f) => f.estado === 'en_proceso');
  const icono = { vencido: '⚠', abierto: '●', resuelto: '✓', descartado: '–' }[est];
  const estadoTxt = abierto ? (todasEnProceso ? 'En proceso' : 'Pendiente') : ESTADOS[f0.estado];
  const plazo = abierto && limite && !delSistema ? textoPlazo(limite, hoy) : '';

  const cuerpo = delSistema ? `<p style="margin:6px 0 0">${g.filas.map((f) => {
    const hecho = f.estado === 'cerrado';
    return `<span class="vm-etiqueta" style="${hecho ? 'text-decoration:line-through;color:var(--v-green)' : ''}">${escape(nombrePortal(f.portal) || 'General')}</span>`;
  }).join('')}</p>${lineasGrupo(g, escape)}` : cuerpoCorreo(g, escape, hoy, direccion);

  const botones = [];
  if (abierto && !todasEnProceso) botones.push(`<button type="button" class="v-btn v-quiet" data-pend-accion="en_proceso" data-ids="${ids}">${BOTON_PROCESO[g.tipo] || 'Ya lo estoy haciendo'}</button>`);
  // Solo lo que no viene de los portales se puede cerrar a mano. Lo de portales lo cierra el sistema.
  if (abierto && !delSistema) botones.push(`<button type="button" class="v-btn v-primary" data-pend-accion="cerrado" data-ids="${ids}">${BOTON_CERRAR[g.tipo] || 'Cerrar'}</button>`);
  if (abierto && (gestiona || deCorreo)) botones.push(`<button type="button" class="v-btn v-quiet" data-pend-accion="descartado" data-ids="${ids}">No aplica</button>`);
  if (!abierto && f0.estado === 'descartado' && gestiona) botones.push(`<button type="button" class="v-btn v-quiet" data-pend-accion="abierto" data-ids="${ids}">Reabrir</button>`);

  const fechaCierre = f0.cerrado_en ? ' el ' + f0.cerrado_en.slice(0, 10) : '';
  const cierre = !abierto
    ? (f0.estado === 'cerrado'
      ? (delSistema ? `Resuelto automáticamente${fechaCierre}: Sedi y el portal ya coinciden.` : `Resuelto${fechaCierre}${f0.nota_cierre ? ': ' + f0.nota_cierre : ''}`)
      : `No aplica${f0.nota_cierre ? ': ' + f0.nota_cierre : ''}`)
    : (delSistema ? 'Se marcará como resuelto solo cuando Sedi y el portal ya coincidan.' : (g.tipo === 'entrega' || g.tipo === 'terminacion' ? 'Se cierra solo cuando Sedi muestre el inmueble como Disponible o el correo diga que ya se entregó.' : ''));

  const dirTxt = direccion.get(g.numero);
  const ciudadTxt = ciudadDe.get(g.numero);
  const titulo = g.numero != null ? `${TIPOS[g.tipo] || g.tipo} · inmueble ${g.numero}${dirTxt ? ' · ' + dirTxt : ''}${ciudadTxt ? ' · ' + ciudadTxt : ''}` : (TIPOS[g.tipo] || g.tipo);
  return `<article class="vm-tarjeta" data-est="${est}">
    <div class="vm-tarjeta-cab"><h4>${escape(titulo)}</h4>
      <span class="vm-estado" data-est="${est}">${icono} ${escape(estadoTxt)}${plazo ? ` · ${escape(plazo)}` : ''}</span></div>
    ${cuerpo}
    <p class="v-muted" style="margin:6px 0 0;font-size:12.5px">Responsable: ${escape(f0.responsable_nombre || 'sin asignar')}${cierre ? ` · ${escape(cierre)}` : ''}</p>
    ${botones.length ? `<div class="vm-acciones">${botones.join('')}</div>` : ''}
  </article>`;
}

async function accionPendiente(ctx, ids, estado) {
  const { supabase, refreshIcons } = ctx;
  let nota = null;
  if (estado === 'cerrado') {
    nota = prompt('¿Qué se hizo? (queda como constancia)', '');
    if (nota === null) return;
  } else if (estado === 'descartado') {
    nota = prompt('¿Por qué no aplica? (obligatorio, queda como constancia)', '');
    if (nota === null) return;
    if (!nota.trim()) { ui.mensaje = 'Para descartar hay que escribir el motivo.'; renderPendientes(ctx).then(refreshIcons); return; }
  }
  let fallo = '';
  for (const id of ids) {
    const { error } = await supabase.rpc('agenda_pendiente_actualizar', { p_id: id, p_estado: estado, p_nota: nota });
    if (error) { fallo = error.message; break; }
  }
  ui.mensaje = fallo ? `No se pudo actualizar: ${fallo}` : '';
  renderPendientes(ctx).then(refreshIcons);
}

/* --------------------------------- Portales --------------------------------- */

async function cargarCargas(ctx) {
  const { supabase, empresaId } = ctx;
  const { data } = await supabase.from('agenda_portales_cargas').select('portal, cargado_en, total_activos')
    .eq('empresa_id', empresaId).order('cargado_en', { ascending: false }).limit(60);
  ui.cargas = {};
  for (const c of data || []) if (!ui.cargas[c.portal]) ui.cargas[c.portal] = c;
}

async function cargarInmuebles(ctx) {
  if (ui.inmuebles) return ui.inmuebles;
  const { supabase, empresaId } = ctx;
  const { data, error } = await supabase.from('agenda_inmuebles')
    .select('numero_inmueble, ciudad, estado_crm, tipo_oferta, valor_canon, valor_venta, direccion, asesor_comercializacion, asesor_captacion, codigo_fincaraiz, codigo_metrocuadrado, codigo_ciencuadras, visto_en_ultima_sincronizacion')
    .eq('empresa_id', empresaId).limit(2000);
  if (error) throw new Error(error.message);
  ui.inmuebles = data || [];
  return ui.inmuebles;
}

async function pintarPortales(ctx) {
  const { el, escape, refreshIcons } = ctx;
  await cargarCargas(ctx);
  const hoy = hoyBogota();
  const estadoCarga = Object.entries(PORTALES).map(([k, p]) => {
    const c = ui.cargas[k];
    if (!c) return `<li><strong>${p.nombre}</strong>: <span style="color:var(--v-red)">nunca se ha cargado</span></li>`;
    const dias = diasEntre(c.cargado_en.slice(0, 10), hoy);
    return `<li><strong>${p.nombre}</strong>: última carga hace ${dias} día(s) · ${c.total_activos} publicaciones${dias > DIAS_MAX_SIN_CARGA ? ' <span style="color:var(--v-red)">— toca cargar de nuevo</span>' : ''}</li>`;
  }).join('');

  const cargados = Object.keys(ui.analisis);
  const sinCodigo = ui.inmuebles ? disponiblesSinCodigo(ui.inmuebles) : null;

  el.innerHTML = `${cabecera(ctx, true)}
    <p class="v-note">Descarga el Excel de publicaciones de cada portal (Fincaraíz te lo envía por correo, Metrocuadrado y Ciencuadras se descargan directo) y súbelos aquí. Se compara con los códigos de portal que tiene Sedi y, al subirlos, los pendientes se guardan solos (los que ya no aparezcan se marcan como resueltos). No se modifica nada en los portales.</p>
    <ul style="margin:12px 0;padding-left:18px;font-size:13.5px">${estadoCarga}</ul>
    <label class="v-field">Archivos de los portales (puedes elegir varios)
      <input type="file" id="por-archivos" class="v-input" accept=".xlsx,.xls" multiple></label>
    ${ui.mensaje ? `<p class="v-note" role="status" style="margin-top:12px">${escape(ui.mensaje)}</p>` : ''}
    ${cargados.length ? resumenCruzado(ctx) : ''}
    ${sinCodigo && sinCodigo.length ? `<details style="margin-top:20px"><summary><strong>${sinCodigo.length} inmuebles Disponibles sin código en ningún portal</strong> (informativo)</summary>
      <p class="v-muted" style="font-size:13px;margin-top:8px">Por la regla de la empresa no deberían estar publicados; si ya no se ofrecen, falta retirarlos en Sedi. No se crean pendientes con esto: hay que verificarlo primero con asesores o propietarios.</p>
      <p style="font-size:13.5px">${sinCodigo.join(', ')}</p></details>` : ''}`;

  enlazarSub(ctx);
  el.querySelector('#por-archivos').onchange = (e) => procesarArchivos(ctx, [...e.target.files]);
  void refreshIcons;
}

/* Resumen de todo lo cargado junto, agrupado por problema (no una tabla por portal). */
function resumenCruzado(ctx) {
  const { escape } = ctx;
  const filas = [];
  for (const [portal, a] of Object.entries(ui.analisis)) for (const i of a.items) filas.push({ ...i, portal, estado: 'abierto', id: i.clave });
  const porTipo = (t) => agrupar(filas.filter((f) => f.tipo === t));
  const seccion = (tipo, titulo, color) => {
    const gs = porTipo(tipo);
    if (!gs.length) return '';
    if (tipo === 'revisar_codigo') {
      // Suelen ser muchos y de publicaciones viejas: una línea por publicación, plegado.
      return `<details style="margin-top:16px"><summary style="font-size:15px;font-weight:600;color:${color}">${titulo} (${gs.length})</summary>
        <p class="v-muted" style="font-size:13px;margin:6px 0">O se bajan del portal, o falta registrar su código en Sedi.</p>
        <div style="display:flex;flex-direction:column;gap:4px">${gs.map((g) => {
          const f = g.filas[0];
          return `<div style="border-left:3px solid ${color};padding:1px 10px;font-size:13px"><strong>${escape(nombrePortal(f.portal))}</strong> ${escape((f.datos || {}).codigo || '')}${(f.datos || {}).referencia ? ` — <span class="v-muted">${escape(f.datos.referencia)}</span>` : ''}</div>`;
        }).join('')}</div></details>`;
    }
    return `<section style="margin-top:16px">
      <h3 style="margin:0 0 6px;font-size:15px;color:${color}">${titulo} (${gs.length})</h3>
      <div style="display:flex;flex-direction:column;gap:6px">${gs.map((g) => {
        const f0 = g.filas[0];
        const quien = f0.responsable_nombre ? ` · <span class="v-muted">${escape(f0.responsable_nombre)}</span>` : '';
        const num = g.numero != null ? `<strong>Inmueble ${g.numero}</strong> — ` : '';
        return `<div style="border-left:3px solid ${color};padding:2px 10px;font-size:13.5px">${num}${g.filas.map((f) => escape(nombrePortal(f.portal))).join(', ')}${quien}${lineasGrupo(g, escape).replace('margin:6px 0 0', 'margin:2px 0 0')}</div>`;
      }).join('')}</div></section>`;
  };
  const totalPortales = Object.keys(ui.analisis).map((k) => {
    const c = ui.analisis[k].cargadoEn;
    return `${nombrePortal(k)} (${ui.analisis[k].totalActivos}${c ? `, cargado ${c.slice(0, 10)}` : ''})`;
  }).join(' · ');
  const hay = filas.length > 0;
  return `<div style="margin-top:18px">
    <p class="v-muted" style="font-size:13px">Publicaciones activas leídas: ${escape(totalPortales)}</p>
    ${hay ? '' : '<p style="margin-top:10px">Sin diferencias: lo que dice Sedi coincide con los portales.</p>'}
    ${seccion('despublicar', 'Publicados que ya no deberían estarlo', 'var(--v-red)')}
    ${seccion('publicar', 'Deberían estar publicados y no lo están', 'var(--v-amber)')}
    ${seccion('revisar_precio', 'Precio distinto entre Sedi y el portal', 'var(--v-blue)')}
    ${seccion('revisar_codigo', 'Publicados en el portal sin código en Sedi', 'var(--v-muted)')}
  </div>`;
}

async function procesarArchivos(ctx, archivos) {
  const { refreshIcons } = ctx;
  if (!archivos.length) return;
  const errores = [];
  const nuevos = [];
  const registrosPorPortal = {};
  let inmuebles;
  try { inmuebles = await cargarInmuebles(ctx); } catch (e) { ui.mensaje = `No se pudo leer el inventario: ${e.message}`; renderPendientes(ctx).then(refreshIcons); return; }
  for (const f of archivos) {
    try {
      const { portal, registros } = await leerExcelPortal(new Uint8Array(await f.arrayBuffer()));
      ui.analisis[portal] = { ...compararPortal(portal, registros, inmuebles), guardado: false, cargadoEn: new Date().toISOString() };
      registrosPorPortal[portal] = registros;
      nuevos.push(portal);
    } catch (e) { errores.push(`${f.name}: ${e.message}`); }
  }
  // Al subir los archivos se guarda solo: crea los pendientes nuevos y marca como resueltos los que
  // ya no aparecen. No hay botón de por medio.
  await guardarPortales(ctx, nuevos, errores, registrosPorPortal);
}

async function guardarPortales(ctx, portales, previos = [], registrosPorPortal = {}) {
  const { supabase, empresaId, refreshIcons } = ctx;
  const partes = [...previos];
  for (const portal of portales) {
    const a = ui.analisis[portal];
    const { data, error } = await supabase.rpc('agenda_portales_guardar', {
      p_empresa_id: empresaId, p_portal: portal, p_items: a.items, p_total_activos: a.totalActivos,
    });
    if (error) { partes.push(`${nombrePortal(portal)}: no se pudo guardar (${error.message})`); continue; }
    a.guardado = true;
    guardarLocal(ctx);
    // La «foto» de lo publicado se guarda para que el sistema siga comparándola solo con Sedi cada madrugada (sql/021).
    // Si la base aún no tiene esa función, el resto funciona igual que antes.
    const registros = registrosPorPortal[portal];
    if (registros?.length) {
      await supabase.rpc('agenda_portales_guardar_foto', { p_empresa_id: empresaId, p_portal: portal, p_registros: registros }).then(() => {}, () => {});
    }
    partes.push(`${nombrePortal(portal)}: guardado — ${data.nuevos} pendiente(s) nuevo(s), ${data.cerrados_solos} resuelto(s) solos`);
  }
  ui.mensaje = partes.join(' · ');
  guardarLocal(ctx);
  renderPendientes(ctx).then(refreshIcons);
}
