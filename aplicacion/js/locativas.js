// Pestaña «Locativas y PQR» (dentro de Por atender): reparaciones pendientes de un inmueble y PQR. Va APARTE de las
// terminaciones/entregas: una entrega es «qué me devuelven este mes» (preparar la visita de inspección y la entrega);
// una locativa es «qué le falta arreglar a este inmueble», esté o no por entregarse. Se enlazan solo por el número de inmueble.
// Tabla agenda_locativas (sql/112). Si aún no existe en la base, la pestaña lo dice y no rompe nada.
import { diasEntre, hoyBogota, textoInmueble } from './vista-meses.js';

const ESTADOS = { abierta: 'Abierta', en_proceso: 'En proceso', resuelta: 'Resuelta', descartada: 'No aplica' };
const TIPOS = { locativa: 'Locativa', pqr: 'PQR' };
const ABIERTAS = ['abierta', 'en_proceso'];
const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const filtrosIniciales = () => ({ ver: 'abiertas', tipo: '', ciudad: '', texto: '' });
export const filtrosLocativas = filtrosIniciales();
export const reiniciarLocativas = () => Object.assign(filtrosLocativas, filtrosIniciales());

/** inmuebles: [{ numero_inmueble, direccion, ciudad }]. recargar(): repinta la pestaña entera. */
export async function montarLocativas(el, { supabase, empresaId, escape, inmuebles, recargar }) {
  const { data, error } = await supabase.from('agenda_locativas')
    .select('id, numero_inmueble, tipo, descripcion, origen, referencia_externa, estado, nota_cierre, responsable_nombre, creado_en')
    .eq('empresa_id', empresaId).order('creado_en', { ascending: true }).limit(2000);
  if (error) {
    el.innerHTML = '<div class="v-empty"><h3>Aún no está activo</h3><p>Las reparaciones locativas y PQR se activan cuando se aplique la actualización de la base de datos (sql/112).</p></div>';
    return;
  }
  const f = filtrosLocativas;
  const porNumero = new Map(inmuebles.map((i) => [Number(i.numero_inmueble), i]));
  const ciudades = [...new Set(inmuebles.map((i) => i.ciudad).filter(Boolean))].sort();
  const hoy = hoyBogota();
  const lista = [...inmuebles].sort((a, b) => Number(a.numero_inmueble) - Number(b.numero_inmueble));
  const opt = (v, t, sel) => `<option value="${escape(v)}" ${sel === v ? 'selected' : ''}>${escape(t)}</option>`;

  el.innerHTML = `<div class="vm">
    <form id="loc-alta" class="vm-barra" aria-label="Agregar locativa o PQR">
      <label class="vm-campo vm-inm">Inmueble<input name="inmueble" class="v-input" list="loc-inm" placeholder="N.º o dirección" required autocomplete="off"></label>
      <datalist id="loc-inm">${lista.map((i) => `<option value="${escape(textoInmueble(i) + (i.ciudad ? ' · ' + i.ciudad : ''))}"></option>`).join('')}</datalist>
      <label class="vm-campo">Tipo<select name="tipo" class="v-input"><option value="locativa">Locativa</option><option value="pqr">PQR</option></select></label>
      <label class="vm-campo vm-buscar">Qué hay que arreglar o responder<input name="descripcion" class="v-input" maxlength="600" required></label>
      <label class="vm-campo">N.º de solicitud (opcional)<input name="ref" class="v-input" maxlength="60" placeholder="Sedi, WhatsApp…"></label>
      <button type="submit" class="v-btn v-primary">Agregar</button>
    </form>
    <p id="loc-aviso" class="v-note" role="status" style="margin-top:8px"></p>
    <div class="vm-barra" role="search" aria-label="Filtros de locativas" style="margin-top:12px">
      <label class="vm-campo vm-buscar">Buscar<input id="loc-texto" type="search" class="v-input" placeholder="Inmueble, dirección, descripción…" value="${escape(f.texto)}" autocomplete="off"></label>
      <label class="vm-campo">Ciudad<select id="loc-ciudad" class="v-input"><option value="">Todas</option>${ciudades.map((c) => opt(c, c, f.ciudad)).join('')}</select></label>
      <label class="vm-campo">Tipo<select id="loc-tipo" class="v-input">${opt('', 'Todos', f.tipo)}${opt('locativa', 'Locativas', f.tipo)}${opt('pqr', 'PQR', f.tipo)}</select></label>
      <label class="vm-campo">Ver<select id="loc-ver" class="v-input">${opt('abiertas', 'Pendientes', f.ver)}${opt('resueltas', 'Resueltas', f.ver)}${opt('todas', 'Todas', f.ver)}</select></label>
    </div>
    <p class="vm-conteo" id="loc-conteo" role="status" aria-live="polite"></p>
    <div id="loc-lista" class="vm-tarjetas"></div></div>`;

  const aviso = (t) => { el.querySelector('#loc-aviso').textContent = t; };
  const pintar = () => {
    const q = sinTildes(f.texto).split(/\s+/).filter(Boolean);
    const filas = (data || []).filter((l) => {
      const inm = porNumero.get(l.numero_inmueble);
      if (f.tipo && l.tipo !== f.tipo) return false;
      if (f.ciudad && inm?.ciudad !== f.ciudad) return false;
      const abierta = ABIERTAS.includes(l.estado);
      if (f.ver === 'abiertas' && !abierta) return false;
      if (f.ver === 'resueltas' && l.estado !== 'resuelta') return false;
      const h = sinTildes(`${l.numero_inmueble} ${inm?.direccion || ''} ${inm?.ciudad || ''} ${l.descripcion} ${l.referencia_externa}`);
      return q.every((p) => h.includes(p));
    });
    el.querySelector('#loc-conteo').textContent = `${filas.length} de ${(data || []).length}`;
    el.querySelector('#loc-lista').innerHTML = filas.length ? filas.map((l) => {
      const inm = porNumero.get(l.numero_inmueble);
      const abierta = ABIERTAS.includes(l.estado);
      const dias = diasEntre(l.creado_en.slice(0, 10), hoy);
      const est = !abierta ? (l.estado === 'resuelta' ? 'resuelto' : 'descartado') : dias > 30 ? 'vencido' : 'abierto';
      return `<article class="vm-tarjeta" data-est="${est}">
        <div class="vm-tarjeta-cab"><h4>${escape(TIPOS[l.tipo])} · inmueble ${l.numero_inmueble}${inm?.direccion ? ' · ' + escape(inm.direccion) : ''}${inm?.ciudad ? ' · ' + escape(inm.ciudad) : ''}</h4>
          <span class="vm-estado" data-est="${est}">${abierta ? (dias > 30 ? '⚠ ' : '● ') : '✓ '}${escape(ESTADOS[l.estado])}${abierta ? ` · hace ${dias} día(s)` : ''}</span></div>
        <p style="margin:6px 0 0">${escape(l.descripcion)}</p>
        <p class="v-muted" style="margin:4px 0 0;font-size:12.5px">${l.referencia_externa ? 'Solicitud ' + escape(l.referencia_externa) + ' · ' : ''}${l.origen !== 'manual' ? 'Origen: ' + escape(l.origen) + ' · ' : ''}${!abierta && l.nota_cierre ? escape(l.nota_cierre) : ''}</p>
        ${abierta ? `<div class="vm-acciones">${l.estado === 'abierta' ? `<button type="button" class="v-btn v-quiet" data-loc="en_proceso" data-id="${l.id}">Ya la estoy gestionando</button>` : ''}<button type="button" class="v-btn v-primary" data-loc="resuelta" data-id="${l.id}">Resuelta</button><button type="button" class="v-btn v-quiet" data-loc="descartada" data-id="${l.id}">No aplica</button></div>` : ''}
      </article>`;
    }).join('') : '<div class="v-empty vm-vacio"><h3>Nada pendiente</h3><p>No hay locativas ni PQR con estos filtros.</p></div>';
    el.querySelectorAll('[data-loc]').forEach((b) => {
      b.onclick = async () => {
        const estado = b.dataset.loc;
        let nota = null;
        if (estado === 'descartada') { nota = prompt('¿Por qué no aplica? (queda como constancia)', ''); if (!nota || !nota.trim()) return; }
        else if (estado === 'resuelta') { nota = prompt('¿Qué se hizo? (opcional)', ''); if (nota === null) return; }
        const ahora = new Date().toISOString();
        const { error: e } = await supabase.from('agenda_locativas').update({
          estado, nota_cierre: nota && nota.trim() ? nota.trim() : null, actualizado_en: ahora, cerrado_en: ABIERTAS.includes(estado) ? null : ahora,
        }).eq('id', b.dataset.id);
        if (e) aviso(`No se pudo actualizar: ${e.message}`); else recargar();
      };
    });
  };

  let deb;
  el.querySelector('#loc-texto').oninput = (e) => { f.texto = e.target.value; clearTimeout(deb); deb = setTimeout(pintar, 120); };
  el.querySelector('#loc-ciudad').onchange = (e) => { f.ciudad = e.target.value; pintar(); };
  el.querySelector('#loc-tipo').onchange = (e) => { f.tipo = e.target.value; pintar(); };
  el.querySelector('#loc-ver').onchange = (e) => { f.ver = e.target.value; pintar(); };
  el.querySelector('#loc-alta').onsubmit = async (e) => {
    e.preventDefault();
    const d = new FormData(e.target);
    const m = String(d.get('inmueble') || '').trim().match(/^(\d+)/);
    const numero = m ? Number(m[1]) : NaN;
    if (!porNumero.has(numero)) { aviso('Elige el inmueble de la lista (empieza por su número).'); return; }
    const { data: sesion } = await supabase.auth.getUser();
    const { error: e2 } = await supabase.from('agenda_locativas').insert({
      empresa_id: empresaId, numero_inmueble: numero, tipo: d.get('tipo'), descripcion: String(d.get('descripcion') || '').trim(),
      referencia_externa: String(d.get('ref') || '').trim(), creado_por: sesion?.user?.id,
    });
    if (e2) aviso(`No se pudo guardar: ${e2.message}`); else recargar();
  };
  pintar();
}
