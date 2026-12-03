// «Correos por anotar en Sedi»: solo los temas que importan, desde una fecha de corte y agrupados por inmueble y tema
// (una anotación por asunto, no una por correo). Los pagos, comunicados y demás no aparecen ni se cuentan; no se borran.
import { traerTodo } from './traer-todo.js';
import { rotuloInmueble } from './casos-direcciones.js';

export const TEMAS_SEDI = { TERMINACION: 'Terminación', ENTREGA: 'Entrega', REPARACION: 'Reparación', PQR: 'Queja o petición', ASAMBLEA: 'Asamblea' };
export const PERIODOS = [[30, 'Últimos 30 días'], [60, 'Últimos 60 días'], [90, 'Últimos 90 días'], [0, 'Todo lo guardado']];
const st = { dias: 30 };

export const desdeDias = (dias, ahora = Date.now()) => (dias ? new Date(ahora - dias * 86400000).toISOString() : '');

/** Agrupa por inmueble + tema. Los grupos con lo más reciente primero. */
export function agruparSedi(correos = [], dias = 30, ahora = Date.now()) {
  const desde = desdeDias(dias, ahora);
  const m = new Map();
  for (const x of correos) {
    if (!TEMAS_SEDI[x.categoria] || !x.inmueble_cod || (desde && new Date(x.fecha).toISOString() < desde)) continue;
    const k = `${x.inmueble_cod}|${x.categoria}`;
    const g = m.get(k) || { clave: k, cod: x.inmueble_cod, tema: x.categoria, correos: [] };
    g.correos.push(x); m.set(k, g);
  }
  const l = [...m.values()];
  l.forEach((g) => g.correos.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))));
  return l.sort((a, b) => String(b.correos[0].fecha).localeCompare(String(a.correos[0].fecha)));
}

async function cargar(supabase, empresaId) {
  const { data } = await traerTodo(() => supabase.from('agenda_inmueble_correos').select('id, inmueble_cod, contrato_ref, categoria, fecha, direccion, resumen, sedi_texto, enlace_drive')
    .eq('empresa_id', empresaId).eq('estado', 'activo').eq('sedi_estado', 'pendiente').not('inmueble_cod', 'is', null).in('categoria', Object.keys(TEMAS_SEDI)).order('fecha', { ascending: false }).order('id'));
  return data || [];
}

export async function contarCorreosPendientesSedi(supabase, empresaId) {
  return agruparSedi(await cargar(supabase, empresaId), st.dias).length;
}

const fechaHora = (iso) => new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });
const linea = (x, escape) => `<li style="margin-top:6px"><span class="v-muted" style="font-size:13px">${escape(fechaHora(x.fecha))} · ${x.direccion === 'entrante' ? 'Recibido' : 'Enviado'}</span><br>${escape(x.resumen || x.sedi_texto || '')}${x.enlace_drive ? ` <a href="${escape(x.enlace_drive)}" target="_blank" rel="noopener noreferrer">Abrir</a>` : ''}</li>`;

export async function pintarPendientesSedi(host, ctx, repintar) {
  const { supabase, empresaId, escape } = ctx;
  const todos = await cargar(supabase, empresaId);
  const grupos = agruparSedi(todos, st.dias);
  const n = grupos.reduce((a, g) => a + g.correos.length, 0);
  const antes = todos.length - n;
  host.innerHTML = `<h3 style="margin:22px 0 4px">Para anotar en Sedi: ${grupos.length} asunto${grupos.length === 1 ? '' : 's'} (${n} correo${n === 1 ? '' : 's'})</h3>
    <p class="v-muted" style="margin:0 0 8px">Solo terminaciones, entregas, reparaciones, quejas y asambleas, juntos por inmueble y tema. Los pagos y demás correos no entran aquí.${antes ? ` Hay ${antes} correos más antiguos que el periodo elegido.` : ''}</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px"><label class="v-field" style="margin:0">Periodo<select id="sedi-dias" class="v-input">${PERIODOS.map(([v, t]) => `<option value="${v}" ${st.dias === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${grupos.length ? '<button type="button" class="v-btn v-primary" id="cor-avisar">Avisarme por correo ahora</button>' : ''}<span id="cor-msg" class="v-muted" role="status"></span></div>
    ${grupos.length === 0 ? '<div class="v-empty"><h3>No hay nada por anotar en este periodo</h3></div>' : `<div style="display:grid;gap:10px">${grupos.map((g, i) => `<div class="v-card" style="padding:12px 14px;border:1px solid var(--v-line);border-radius:10px">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${escape(TEMAS_SEDI[g.tema])} · ${escape(rotuloInmueble(g.cod))}</strong><span class="v-muted" style="font-size:13px">${g.correos.length} correo${g.correos.length === 1 ? '' : 's'} · ${escape(g.correos[0].contrato_ref || 'sin contrato')}</span></div>
      <ul style="list-style:none;padding:0;margin:4px 0 0">${g.correos.slice(0, 2).map((x) => linea(x, escape)).join('')}</ul>
      ${g.correos.length > 2 ? `<details style="margin-top:4px"><summary style="cursor:pointer;min-height:32px">Ver los otros ${g.correos.length - 2}</summary><ul style="list-style:none;padding:0;margin:0">${g.correos.slice(2).map((x) => linea(x, escape)).join('')}</ul></details>` : ''}
      <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button type="button" class="v-btn" data-sedi-hecho="${i}">Marcar anotado</button><button type="button" class="v-btn" data-sedi-omitir="${i}">No hace falta anotarlo</button></div></div>`).join('')}</div>`}`;
  host.querySelector('#sedi-dias').onchange = (e) => { st.dias = Number(e.target.value); repintar(); };
  const marcar = async (g, estado) => {
    const ids = g.correos.map((x) => x.id);
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await supabase.from('agenda_inmueble_correos').update({ sedi_estado: estado, sedi_hecho_en: new Date().toISOString() }).in('id', ids.slice(i, i + 100));
      if (error) { host.querySelector('#cor-msg').textContent = 'No se pudo marcar: ' + error.message; return; }
    }
    repintar();
  };
  host.querySelectorAll('[data-sedi-hecho]').forEach((b) => { b.onclick = () => marcar(grupos[+b.dataset.sediHecho], 'hecho'); });
  host.querySelectorAll('[data-sedi-omitir]').forEach((b) => { b.onclick = () => marcar(grupos[+b.dataset.sediOmitir], 'omitido'); });
  const av = host.querySelector('#cor-avisar');
  if (av) av.onclick = async () => {
    const msg = host.querySelector('#cor-msg'); av.disabled = true; msg.textContent = 'Enviando el aviso…';
    const { data, error } = await supabase.functions.invoke('avisar-sync-sedi', { body: { empresa_id: empresaId, manual: true } });
    av.disabled = false;
    msg.textContent = error || !data || !data.ok ? 'No se pudo enviar el aviso: ' + ((data && data.error) || (error && error.message) || 'error desconocido') : data.enviado ? (data.pruebas ? 'Aviso enviado a la dirección de pruebas.' : 'Aviso enviado a los administradores.') : (data.motivo || 'No se envió.');
  };
}
