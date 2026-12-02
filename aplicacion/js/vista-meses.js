// Vista por meses reutilizable (Por atender, Asambleas): agrupa por mes, barra de filtros y pintado de la lista.
// No sabe nada de los datos de cada módulo: recibe getFecha / getInmueble / getTexto y un renderTarjeta.
// Orden: meses pasados con pendientes abiertos (vencidos) → mes actual → meses siguientes → sin fecha.
// La lógica de agrupar y filtrar es pura (se prueba con node --test, tests/vista-meses.test.mjs).

export const NOMBRES_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const hoyBogota = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
/** Días entre dos fechas AAAA-MM-DD, sin depender de la zona horaria. */
export const diasEntre = (a, b) => Math.round((Date.UTC(...b.split('-').map((n, i) => (i === 1 ? n - 1 : +n))) - Date.UTC(...a.split('-').map((n, i) => (i === 1 ? n - 1 : +n)))) / 86400000);
export const mesDe = (iso) => (iso ? iso.slice(0, 7) : '');

/** «30 de noviembre de 2026» o «martes 1 de diciembre» sin que el huso horario corra el día. */
export function fechaLarga(iso, conDia = true) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dia = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${conDia ? dia + ' ' : ''}${d} de ${NOMBRES_MES[m - 1]}${conDia ? '' : ' de ' + y}`;
}

/**
 * Agrupa por mes. `abierto(it)` dice si el elemento sigue pendiente: solo esos hacen que un mes pasado sea «vencido».
 * Un mes pasado cuyos elementos están todos resueltos se muestra como mes normal (historial), después de los vencidos.
 */
export function agruparPorMes(items, getFecha, hoy, abierto = () => true) {
  const mapa = new Map();
  for (const it of items) {
    const f = getFecha(it);
    const k = f ? mesDe(f) : 'sin-fecha';
    if (!mapa.has(k)) mapa.set(k, []);
    mapa.get(k).push(it);
  }
  const actual = mesDe(hoy);
  const grupos = [...mapa.entries()].map(([clave, lista]) => {
    const sinFecha = clave === 'sin-fecha';
    const [anio, mes] = sinFecha ? [0, 0] : clave.split('-').map(Number);
    let tipo = 'futuro';
    if (sinFecha) tipo = 'sin_fecha';
    else if (clave < actual) tipo = lista.some(abierto) ? 'vencido' : 'pasado';
    else if (clave === actual) tipo = 'actual';
    lista.sort((a, b) => (getFecha(a) || '9999').localeCompare(getFecha(b) || '9999'));
    return { clave, tipo, anio, mes, etiqueta: sinFecha ? 'Sin fecha' : `${cap(NOMBRES_MES[mes - 1])} ${anio}`, items: lista, abiertos: lista.filter(abierto).length };
  });
  const rango = { vencido: 0, actual: 1, futuro: 2, pasado: 3, sin_fecha: 4 };
  return grupos.sort((a, b) => rango[a.tipo] - rango[b.tipo] || (a.tipo === 'pasado' ? b.clave.localeCompare(a.clave) : a.clave.localeCompare(b.clave)));
}

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** f = { mes: ''|'vencidos'|'1'..'12'|'sin-fecha', anio: ''|'2026', inmueble: ''|número exacto, inmuebleLibre: '' (parte del número o la dirección), texto: '' } */
export function filtrarItems(items, f, { getFecha, getInmueble, getTexto, getCiudad = () => '', abierto = () => true, hoy = hoyBogota() }) {
  const q = sinTildes(f.texto).trim().split(/\s+/).filter(Boolean);
  return items.filter((it) => {
    const fecha = getFecha(it);
    if (f.anio && (!fecha || fecha.slice(0, 4) !== String(f.anio))) return false;
    if (f.ciudad && getCiudad(it) !== f.ciudad) return false;
    if (f.mes === 'sin-fecha' && fecha) return false;
    if (f.mes === 'vencidos' && !(fecha && mesDe(fecha) < mesDe(hoy) && abierto(it))) return false;
    if (/^\d+$/.test(f.mes || '') && (!fecha || Number(fecha.slice(5, 7)) !== Number(f.mes))) return false;
    if (f.inmueble !== '' && f.inmueble != null && String(getInmueble(it) ?? '') !== String(f.inmueble)) return false;
    if (f.inmuebleLibre) {
      const h = sinTildes(`${getTexto(it)} ${getInmueble(it) ?? ''}`);
      if (!sinTildes(f.inmuebleLibre).split(/\s+/).every((p) => h.includes(p))) return false;
    }
    if (q.length) {
      const h = sinTildes(`${getTexto(it)} ${getInmueble(it) ?? ''}`);
      if (!q.every((p) => h.includes(p))) return false;
    }
    return true;
  });
}

/** Lo que ofrecen los desplegables de mes y año según lo que hay realmente. */
export function opcionesDe(items, getFecha, hoy = hoyBogota()) {
  const anios = new Set([hoy.slice(0, 4)]);
  let hayVencidos = false; let haySinFecha = false;
  for (const it of items) { const f = getFecha(it); if (f) anios.add(f.slice(0, 4)); else haySinFecha = true; }
  return { anios: [...anios].sort(), haySinFecha, hayVencidos };
}

/** «391 · Cra 7 #12-30» → 391 (para el campo de inmueble con lista). */
export function numeroDeTexto(t) {
  const m = String(t || '').trim().match(/^(\d+)/);
  return m ? m[1] : '';
}

export const textoInmueble = (i) => `${i.numero_inmueble ?? i.numero} · ${i.direccion || 'sin dirección'}`;

/* ------------------------------ Pintado ------------------------------ */

/**
 * Monta barra + lista dentro de `el`. `estado` es un objeto que el módulo conserva entre repintados.
 * opts: { items, estado, getFecha, getInmueble, getTexto, abierto, renderTarjeta(it, info), inmuebles:[{numero_inmueble,direccion}],
 *         extraHtml, enlazarExtra(onCambio), escape, vacio, resumenGrupo(grupo) }
 */
export function montarVistaMeses(el, opts) {
  const { items, estado: f, getFecha, getInmueble, getTexto, getCiudad = () => '', ciudades = [], abierto = () => true, renderTarjeta, inmuebles = [], extraHtml = '', enlazarExtra, escape, vacio = 'Nada pendiente con estos filtros.', resumenGrupo } = opts;
  const hoy = hoyBogota();
  const { anios } = opcionesDe(items, getFecha, hoy);
  const mesesOpc = [['', 'Todos'], ['vencidos', 'Solo vencidos'], ...NOMBRES_MES.map((n, i) => [String(i + 1), cap(n)]), ['sin-fecha', 'Sin fecha']];
  const textoInm = f.inmuebleTexto || '';
  const lista = [...inmuebles].sort((a, b) => Number(a.numero_inmueble) - Number(b.numero_inmueble));

  el.innerHTML = `<div class="vm">
    <div class="vm-barra" role="search" aria-label="Filtros">
      <label class="vm-campo vm-buscar">Buscar<input id="vm-texto" type="search" class="v-input" placeholder="Inmueble, dirección, conjunto, asesor…" value="${escape(f.texto)}" autocomplete="off"></label>
      <label class="vm-campo">Mes<select id="vm-mes" class="v-input">${mesesOpc.map(([v, t]) => `<option value="${v}" ${f.mes === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="vm-campo">Año<select id="vm-anio" class="v-input"><option value="">Todos</option>${anios.map((a) => `<option value="${a}" ${String(f.anio) === a ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
      ${ciudades.length ? `<label class="vm-campo">Ciudad<select id="vm-ciudad" class="v-input"><option value="">Todas</option>${ciudades.map((c) => `<option value="${escape(c)}" ${f.ciudad === c ? 'selected' : ''}>${escape(c)}</option>`).join('')}</select></label>` : ''}
      <label class="vm-campo vm-inm">Inmueble<input id="vm-inm" class="v-input" list="vm-inm-lista" placeholder="N.º o dirección" value="${escape(textoInm)}" autocomplete="off"></label>
      <datalist id="vm-inm-lista">${lista.map((i) => `<option value="${escape(textoInmueble(i))}"></option>`).join('')}</datalist>
      ${extraHtml}
      <button type="button" class="v-btn v-quiet vm-limpiar" id="vm-limpiar">Quitar filtros</button>
    </div>
    <p class="vm-conteo" id="vm-conteo" role="status" aria-live="polite"></p>
    <div id="vm-lista"></div>
  </div>`;

  const pintarLista = () => {
    const visibles = filtrarItems(items, f, { getFecha, getInmueble, getTexto, getCiudad, abierto, hoy });
    const grupos = agruparPorMes(visibles, getFecha, hoy, abierto);
    const filtrado = f.texto || f.mes || f.anio || f.ciudad || f.inmueble || f.inmuebleLibre;
    el.querySelector('#vm-conteo').textContent = `${visibles.length} de ${items.length}${filtrado ? ' (con filtros)' : ''}`;
    el.querySelector('#vm-lista').innerHTML = !grupos.length
      ? `<div class="v-empty vm-vacio"><h3>Sin resultados</h3><p>${escape(vacio)}</p>${filtrado ? '<button type="button" class="v-btn v-primary" data-vm-quitar>Quitar filtros</button>' : ''}</div>`
      : grupos.map((g) => {
        const marca = { vencido: 'Vencido', actual: 'Mes actual', futuro: '', pasado: 'Historial', sin_fecha: '' }[g.tipo];
        const pend = g.abiertos ? `${g.abiertos} por atender` : 'todo al día';
        return `<details class="vm-mes" data-tipo="${g.tipo}" data-m="${g.mes}" ${g.tipo === 'pasado' ? '' : 'open'}>
          <summary class="vm-mes-cab"><span class="vm-mes-nombre">${g.tipo === 'vencido' ? '⚠ ' : ''}${escape(g.etiqueta)}</span>${marca ? `<span class="vm-chip vm-chip-${g.tipo}">${marca}</span>` : ''}<span class="vm-mes-cuenta">${pend}</span>${resumenGrupo ? `<span class="vm-mes-resumen">${escape(resumenGrupo(g))}</span>` : ''}</summary>
          <div class="vm-tarjetas">${g.items.map((it) => renderTarjeta(it, { hoy, grupo: g })).join('')}</div></details>`;
      }).join('');
    opts.alRepintar?.(el.querySelector('#vm-lista'));
    el.querySelectorAll('[data-vm-quitar]').forEach((b) => { b.onclick = limpiar; });
  };

  const limpiar = () => {
    Object.assign(f, { texto: '', mes: '', anio: '', ciudad: '', inmueble: '', inmuebleTexto: '', inmuebleLibre: '' });
    opts.alLimpiar?.();
    montarVistaMeses(el, opts);
  };

  el.querySelector('#vm-texto').oninput = (e) => { f.texto = e.target.value; pintarLista(); };
  el.querySelector('#vm-mes').onchange = (e) => { f.mes = e.target.value; pintarLista(); };
  el.querySelector('#vm-anio').onchange = (e) => { f.anio = e.target.value; pintarLista(); };
  const selCiudad = el.querySelector('#vm-ciudad');
  if (selCiudad) selCiudad.onchange = (e) => { f.ciudad = e.target.value; pintarLista(); };
  el.querySelector('#vm-inm').oninput = (e) => {
    const v = e.target.value;
    f.inmuebleTexto = v;
    // Elegido de la lista («391 · Cra 7 #12-30») filtra por ese inmueble exacto; si se escribe a mano, busca por parte del número o de la dirección.
    const exacto = /^\s*\d+\s*·/.test(v);
    f.inmueble = exacto ? numeroDeTexto(v) : '';
    f.inmuebleLibre = exacto ? '' : v.trim();
    pintarLista();
  };
  el.querySelector('#vm-limpiar').onclick = limpiar;
  enlazarExtra?.(pintarLista, el);
  pintarLista();
  return { repintar: pintarLista };
}
