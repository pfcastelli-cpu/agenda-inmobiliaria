// Página pública /busco/<token>: quien preguntó por un inmueble que ya no está deja qué busca y autoriza que le
// avisemos (RPC agenda_busqueda_*, sql/134). El token del correo es la credencial. /busco/demo muestra datos inventados.
import { supabase, hayConfiguracionSupabase } from './cliente-supabase.js';
import { aplicarMarcaPublica } from './marca-publica.js';

const raiz = document.getElementById('pu-main');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = { token: '', demo: false, paso: 'cargando', datos: null, b: null, autoriza: false, guardando: false, error: '', tokenAviso: '' };

const DEMO = {
  empresa: 'Inmobiliaria de ejemplo', nombre: 'Camila', correo: 'ca***@ejemplo.co', actual: null,
  sugerida: { operacion: 'arriendo', ciudad: 'Bogotá, D.C.', tipo: 'APARTAMENTO', habitaciones: 2 },
  zonas: ['Usaquén', 'Chapinero', 'Suba'].map((localidad) => ({ ciudad: 'Bogotá, D.C.', tipo: 'APARTAMENTO', localidad }))
    .concat([{ ciudad: 'Barranquilla', tipo: 'CASA', localidad: 'Riomar' }]),
};

const texto = () => `Autorizo a ${state.datos.empresa || 'la inmobiliaria'} a guardar estos datos y a escribirme por correo cuando tenga inmuebles que coincidan con lo que busco. Puedo dejar de recibirlos cuando quiera.`;
const unicos = (campo, filtro = () => true) => [...new Set(state.datos.zonas.filter(filtro).map((z) => z[campo]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
const titulo = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1).toLowerCase();
const miles = (n) => (n ? Number(n).toLocaleString('es-CO') : '');
const opciones = (lista, sel, vacio, ver = (x) => x) => `${vacio === null ? '' : `<option value="">${vacio}</option>`}${lista.map((v) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(ver(v))}</option>`).join('')}`;
const campo = (id, nombre, control) => `<label for="${id}" style="display:block;margin:14px 0 6px;font-weight:600">${nombre}</label>${control}`;

function vista() {
  if (state.paso === 'cargando') return '<div class="pu-confirmacion"><p>Cargando…</p></div>';
  if (state.paso === 'error') return `<div class="pu-error">${esc(state.error)}</div>`;
  const d = state.datos; const b = state.b;
  if (state.paso === 'listo') {
    return `<div class="pu-confirmacion"><div class="pu-icono">✓</div><h2>Listo, quedó anotado</h2>
      <p>Apenas tengamos algo así te escribimos a <strong>${esc(d.correo)}</strong>, máximo un correo al día.</p>
      ${state.tokenAviso ? `<p style="margin-top:16px"><a class="pu-link" href="/avisos/${esc(state.tokenAviso)}">Cambiar cada cuánto o dejar de recibirlos</a></p>` : ''}</div>`;
  }
  const localidades = unicos('localidad', (z) => z.ciudad === b.ciudad);
  return `<form class="pu-card" id="bu-form" novalidate><h2>${d.nombre ? `${esc(titulo(d.nombre))}, ¿qué estás buscando?` : '¿Qué estás buscando?'}</h2>
    <p>Un minuto. Apenas llegue algo así, te lo enviamos a ${esc(d.correo)}.</p>
    ${campo('bu-operacion', 'Quiero', `<select id="bu-operacion" data-c="operacion">${opciones(['arriendo', 'venta'], b.operacion, 'Elige…', (v) => (v === 'venta' ? 'Comprar' : 'Arrendar'))}</select>`)}
    ${campo('bu-ciudad', 'Ciudad', `<select id="bu-ciudad" data-c="ciudad">${opciones(unicos('ciudad'), b.ciudad, 'Elige…')}</select>`)}
    ${campo('bu-tipo', 'Tipo de inmueble', `<select id="bu-tipo" data-c="tipo">${opciones(unicos('tipo'), b.tipo, 'Cualquiera', titulo)}</select>`)}
    ${localidades.length ? `<fieldset style="border:0;padding:0;margin:14px 0 0"><legend style="font-weight:600;margin-bottom:6px">Zonas que te sirven <small>(si no marcas ninguna, vale toda la ciudad)</small></legend>
      <div style="display:flex;flex-wrap:wrap;gap:8px">${localidades.map((l) => `<label class="pu-eleccion" style="padding:8px 12px;gap:8px;align-items:center"><input type="checkbox" data-localidad value="${esc(l)}" ${b.localidades.includes(l) ? 'checked' : ''}><span>${esc(titulo(l))}</span></label>`).join('')}</div></fieldset>` : ''}
    ${campo('bu-barrio', 'Barrio preferido <small>(opcional)</small>', `<input id="bu-barrio" data-c="barrio" maxlength="80" value="${esc(b.barrio)}">`)}
    ${campo('bu-presupuesto', b.operacion === 'venta' ? 'Hasta cuánto quieres pagar' : 'Hasta cuánto al mes', `<input id="bu-presupuesto" data-c="presupuesto" inputmode="numeric" maxlength="15" placeholder="Ejemplo: 3.000.000" value="${miles(b.presupuesto)}">`)}
    ${campo('bu-habitaciones', 'Habitaciones, mínimo', `<select id="bu-habitaciones" data-c="habitaciones">${opciones(['1', '2', '3', '4'], String(b.habitaciones || ''), 'No importa')}</select>`)}
    <label class="pu-eleccion" style="margin-top:14px"><input type="checkbox" id="bu-parqueadero" ${b.parqueadero ? 'checked' : ''}><span>Necesito parqueadero</span></label>
    ${campo('bu-nota', '¿Algo más? <small>(opcional)</small>', `<input id="bu-nota" data-c="nota" maxlength="300" value="${esc(b.nota)}">`)}
    <label class="pu-eleccion" style="margin-top:20px"><input type="checkbox" id="bu-autoriza" ${state.autoriza ? 'checked' : ''}><span>${esc(texto())}</span></label>
    <div class="pu-error" role="alert" style="${state.error ? '' : 'display:none'}">${esc(state.error)}</div>
    <button class="pu-main" type="submit" style="margin-top:14px" ${state.guardando ? 'disabled' : ''}>${state.guardando ? 'Guardando…' : 'Avísenme'}</button>
  </form>`;
}

function render() {
  raiz.innerHTML = vista();
  const b = state.b;
  raiz.querySelectorAll('[data-c]').forEach((x) => x.addEventListener('change', () => {
    const c = x.dataset.c;
    b[c] = c === 'presupuesto' ? Number(x.value.replace(/\D/g, '').slice(0, 12)) : x.value;
    if (c === 'ciudad') b.localidades = [];
    if (c === 'presupuesto') x.value = miles(b.presupuesto);
    if (c === 'ciudad' || c === 'operacion') render();
  }));
  raiz.querySelectorAll('[data-localidad]').forEach((x) => x.addEventListener('change', () => {
    b.localidades = [...raiz.querySelectorAll('[data-localidad]:checked')].map((y) => y.value);
  }));
  raiz.querySelector('#bu-parqueadero')?.addEventListener('change', (e) => { b.parqueadero = e.target.checked; });
  raiz.querySelector('#bu-autoriza')?.addEventListener('change', (e) => { state.autoriza = e.target.checked; });
  raiz.querySelector('#bu-form')?.addEventListener('submit', guardar);
}

async function guardar(e) {
  e.preventDefault();
  const falta = !state.b.operacion || !state.b.ciudad ? 'Dinos si quieres arrendar o comprar, y en qué ciudad.'
    : !state.autoriza ? 'Marca la casilla de autorización para que podamos escribirte.' : '';
  state.error = falta;
  if (falta) { render(); return; }
  state.guardando = true; render();
  const { data, error } = state.demo ? { data: { ok: true } }
    : await supabase.rpc('agenda_busqueda_guardar', { p_token: state.token, p_busqueda: state.b, p_autoriza: true, p_texto: texto() });
  state.guardando = false;
  if (error || !data?.ok) { state.error = /venci|funciona/i.test(error?.message || '') ? 'Este enlace no funciona o ya venció.' : 'No pudimos guardar. Inténtalo de nuevo.'; render(); return; }
  state.tokenAviso = data.token || '';
  state.paso = 'listo';
  render();
}

const fallar = (mensaje) => { state.paso = 'error'; state.error = mensaje; render(); };

async function iniciar() {
  state.token = window.location.pathname.match(/busco\/(demo|[0-9a-f-]{36})/i)?.[1] || new URLSearchParams(window.location.search).get('token') || '';
  state.demo = state.token === 'demo';
  if (!state.token) return fallar('Este enlace no funciona o ya venció.');
  if (!state.demo && !hayConfiguracionSupabase()) return fallar('No pudimos cargar la página. Inténtalo de nuevo en unos minutos.');
  state.b = {};
  render();
  const { data, error } = state.demo ? { data: DEMO } : await supabase.rpc('agenda_busqueda_obtener', { p_token: state.token });
  if (error || !data || data.error) return fallar('Este enlace no funciona o ya venció.');
  state.datos = data;
  const previa = data.actual || data.sugerida || {};
  state.b = { operacion: '', ciudad: '', tipo: '', barrio: '', presupuesto: 0, habitaciones: '', parqueadero: false, nota: '', ...previa, localidades: previa.localidades || [] };
  state.paso = 'formulario';
  return render();
}

aplicarMarcaPublica();
iniciar();
