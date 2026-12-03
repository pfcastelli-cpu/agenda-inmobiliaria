// Casos DETECTADOS por correo: el lector (archivo-correos-inmuebles.gs) guarda cada correo importante; aquí se agrupan por
// inmueble + contrato + tema y se muestran como casos "por verificar". El humano solo comprueba que esté bien.
// La verificación y los datos que completa una persona (quién asiste, si se avisó al propietario, poder) se guardan en
// agenda_casos_detectados (sql/125). Si esa tabla aún no existe, se recuerdan en el navegador (localStorage).
import { traerTodo } from './traer-todo.js';
import { montarLineaTiempo, eventoDeCorreo, FAMILIA } from './casos-linea-tiempo.js';
import { balonDetectado, htmlBalon, enlazarBalon } from './casos-balon.js';
import { rotuloInmueble } from './casos-direcciones.js';
import { colorMes, claveMes, rotuloMes } from './casos-panorama.js';

const UNO = { terminacion: 'Terminación', mantenimiento: 'Mantenimiento', pqr: 'PQR', asamblea: 'Asamblea' };
const LS = 'casos_detectados_verificados';
const fecha = (iso) => (iso ? new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' }) : '');
const fechaHora = (iso) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', hour12: false, timeZone: 'America/Bogota' });
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^(\s*(re|rv|fwd|fw|enc)\s*:\s*)+/i, '').replace(/[^a-z0-9]/g, '').slice(0, 60);
const clip = (s, n) => (String(s || '').length > n ? String(s).slice(0, n - 1) + '…' : String(s || ''));

// Estado por caso detectado: { estado: 'por_verificar' | 'verificado' | 'descartado', datos: { asistente, propietario_avisado, poder } }
let estadoDet = {};
let ctxDet = { supabase: null, empresaId: null, enBase: false, asesores: [] };
const leerLocal = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch { return {}; } };
const guardarLocal = () => { try { localStorage.setItem(LS, JSON.stringify(estadoDet)); } catch { /* sin almacenamiento: no se recuerda */ } };
const estadoDe = (clave) => estadoDet[clave] || { estado: 'por_verificar', datos: {} };

/** Cambia el estado y/o los datos de un caso detectado y lo guarda (base si existe la tabla; si no, en el navegador). */
async function guardarEstado(clave, tipo, parche) {
  const ant = estadoDe(clave);
  const nuevo = { estado: parche.estado || ant.estado, datos: { ...ant.datos, ...(parche.datos || {}) } };
  estadoDet[clave] = nuevo;
  const { supabase, empresaId } = ctxDet;
  if (supabase && ctxDet.enBase) {
    const fila = { empresa_id: empresaId, clave, tipo, estado: nuevo.estado, datos: nuevo.datos, actualizado_en: new Date().toISOString(), ...(parche.estado === 'verificado' ? { verificado_en: new Date().toISOString() } : {}) };
    const { error } = await supabase.from('agenda_casos_detectados').upsert(fila, { onConflict: 'empresa_id,clave' });
    if (!error) return null;
    guardarLocal();
    return 'No se pudo guardar en la base (' + error.message + '); quedó recordado solo en este navegador.';
  }
  guardarLocal();
  return null;
}

export async function cargarCorreosEmpresa(supabase, empresaId) {
  const { data, error } = await traerTodo(() => supabase.from('agenda_inmueble_correos').select('*').eq('empresa_id', empresaId).eq('estado', 'activo').order('fecha', { ascending: true }).order('id'));
  ctxDet = { supabase, empresaId, enBase: false, asesores: ctxDet.asesores };
  const det = await supabase.from('agenda_casos_detectados').select('*').eq('empresa_id', empresaId).limit(2000);
  estadoDet = {};
  if (!det.error && Array.isArray(det.data)) {
    ctxDet.enBase = true;
    det.data.forEach((fl) => { estadoDet[fl.clave] = { estado: fl.estado, datos: fl.datos || {} }; });
  } else {
    Object.entries(leerLocal()).forEach(([k, v]) => { estadoDet[k] = typeof v === 'string' ? { estado: v === 'ok' ? 'verificado' : 'descartado', datos: {} } : v; });
  }
  if (!ctxDet.asesores.length) {
    const a = await supabase.from('agenda_asesores').select('nombre').eq('empresa_id', empresaId).limit(200);
    ctxDet.asesores = (a.data || []).map((x) => x.nombre).filter(Boolean);
  }
  return { correos: data || [], error };
}

/* ------------------------------ Agrupar ------------------------------ */
export function agruparDetectados(correos, tipo, casosReales = []) {
  const grupos = new Map();
  for (const x of correos) {
    if (FAMILIA[x.categoria] !== tipo) continue;
    const clave = x.inmueble_cod ? `${tipo}|${x.inmueble_cod}|${x.contrato_ref || ''}` : `${tipo}|?|${norm(x.asunto)}`;
    if (!grupos.has(clave)) grupos.set(clave, { clave, tipo, cod: x.inmueble_cod || '', contrato: x.contrato_ref || '', correos: [] });
    grupos.get(clave).correos.push(x);
  }
  // Si ya existe un caso real (traído de Sedi) del mismo inmueble o contrato, sus correos aparecen en la línea de tiempo de ese caso.
  const cubierto = (g) => g.cod && casosReales.some((c) => String((c.datos || {}).n_inmueble || '') === String(g.cod) || (g.contrato && c.contrato_ref === g.contrato));
  return [...grupos.values()].filter((g) => !cubierto(g)).map(completar).sort((a, b) => b.ultimo.localeCompare(a.ultimo));
}

const ES_PODER = /poder|autoriz|representa|delega/i;
const ES_ASISTE = /asistir[aá]|representar[aá]|asistencia|delegad|asiste|nos representa/i;

function completar(g) {
  const cs = g.correos; // ya ordenados por fecha ascendente
  const prim = (f) => cs.find(f) || null;
  const texto = (x) => `${x.asunto} ${x.resumen}`;
  g.primero = cs[0].fecha; g.ultimo = cs[cs.length - 1].fecha;
  g.titulo = g.cod ? `${UNO[g.tipo]} · ${rotuloInmueble(g.cod)}${g.contrato ? ' · ' + g.contrato : ''}` : `${UNO[g.tipo]} · ${clip(cs[0].asunto.replace(/^(\s*(re|rv|fwd|fw)\s*:\s*)+/i, ''), 70)}`;
  let h = [];
  if (g.tipo === 'terminacion') {
    h = [
      ['Aviso o solicitud del arrendatario', prim((x) => x.direccion === 'entrante' && x.parte === 'arrendatario' && x.categoria === 'TERMINACION') || prim((x) => x.parte === 'arrendatario')],
      ['Aviso o comunicación al propietario', prim((x) => x.direccion === 'saliente' && x.parte === 'propietario') || prim((x) => x.parte === 'propietario')],
      ['Respuesta o decisión del propietario', prim((x) => x.direccion === 'entrante' && x.parte === 'propietario')],
      ['Entrega del inmueble', prim((x) => x.categoria === 'ENTREGA')],
    ];
  } else if (g.tipo === 'asamblea') {
    const poder = prim((x) => x.direccion === 'entrante' && ES_PODER.test(texto(x)));
    h = [
      ['Convocatoria recibida por nosotros', prim((x) => x.direccion === 'entrante' && x !== poder) || cs[0]],
      ['Convocatoria enviada al propietario', prim((x) => x.direccion === 'saliente')],
      ['Poder o autorización del propietario', poder],
      ['Quién asistirá por la empresa', prim((x) => ES_ASISTE.test(x.resumen || ''))],
    ];
  } else if (g.tipo === 'mantenimiento') {
    h = [
      ['Solicitud o aviso del daño', cs[0]],
      ['Cotización o anticipo', prim((x) => /cotiz|anticipo|presupuesto|\$/i.test(texto(x)))],
      ['Ingreso o inspección al inmueble', prim((x) => /ingreso|inspecci|visita|autorizaci/i.test(texto(x)))],
    ];
  } else {
    h = [['Queja o petición recibida', prim((x) => x.direccion === 'entrante') || cs[0]], ['Respuesta enviada', prim((x) => x.direccion === 'saliente')]];
  }
  g.hitos = h.map(([rotulo, correo]) => ({ rotulo, correo }));
  return g;
}

/** Hitos del caso mezclando lo que detectó el lector con lo que una persona marcó a mano (asistente, aviso al propietario, poder). */
function hitosEfectivos(g) {
  const d = estadoDe(g.clave).datos;
  return g.hitos.map((h) => {
    const base = { rotulo: h.rotulo, correo: h.correo, ok: !!h.correo, manual: '', no: false, nota: '' };
    if (g.tipo !== 'asamblea') return base;
    const campo = h.rotulo.startsWith('Convocatoria enviada') ? 'propietario_avisado' : h.rotulo.startsWith('Poder') ? 'poder' : h.rotulo.startsWith('Quién asistirá') ? 'asistente' : '';
    if (!campo) return base;
    if (campo === 'asistente') { if (d.asistente) { base.ok = true; base.manual = d.asistente; } return base; }
    if (d[campo] === 'si') { base.ok = true; base.manual = 'Sí'; base.nota = 'confirmado por una persona'; }
    else if (d[campo] === 'no') { base.ok = false; base.no = true; base.manual = 'No'; base.nota = 'confirmado por una persona'; }
    return base;
  });
}
const FALTA_TXT = { 'Convocatoria enviada al propietario': 'avisar al propietario', 'Poder o autorización del propietario': 'poder del propietario', 'Quién asistirá por la empresa': 'quién asistirá' };
function faltantes(g) {
  if (g.tipo !== 'asamblea') return [];
  return hitosEfectivos(g).filter((h) => !h.ok && !h.no && FALTA_TXT[h.rotulo]).map((h) => FALTA_TXT[h.rotulo]);
}

/* ------------------------- Pintar: ficha tipo tabla ------------------------- */
const CSS = `
.dt-ficha{margin-top:10px;border:1px solid #c9d3df;border-radius:12px;overflow:hidden;background:#fff}
.dt-ficha-cab{background:#1A2C45;color:#fff;padding:12px 16px;display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap;align-items:center}
.dt-ficha-cab h3{margin:0;font-size:18px;color:#fff}
.dt-ficha table{width:100%;border-collapse:collapse}
.dt-ficha th{width:34%;text-align:left;background:#E8EFF7;color:#1A2C45;font-size:13px;font-weight:700;padding:8px 14px;border-top:1px solid #d7dfe9;vertical-align:top}
.dt-ficha td{padding:8px 14px;border-top:1px solid #d7dfe9;font-size:15px;overflow-wrap:anywhere}
.dt-sello{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;background:#FFF4DF;color:#8F5500}
.dt-sello.ok{background:#E3F4F3;color:#0B6661}
.dt-hitos{margin-top:12px;border:1px solid #c9d3df;border-radius:12px;overflow:hidden;background:#fff}
.dt-hitos h3{margin:0;padding:10px 16px;background:#0B7A75;color:#fff;font-size:16px}
.dt-hito{display:grid;grid-template-columns:26px 1fr auto;gap:10px;padding:10px 14px;border-top:1px solid #d7dfe9;align-items:start}
.dt-hito:first-of-type{border-top:0}
.dt-hito .dt-ic{font-size:18px;line-height:1.2}
.dt-hito small{display:block;color:#4F5B6C;font-size:13px;margin-top:2px}
.dt-falta{color:#8a94a3}
.dt-btn{display:inline-flex;align-items:center;min-height:40px;padding:0 14px;border-radius:999px;background:#1A2C45;color:#fff;font-weight:700;font-size:14px;text-decoration:none;border:0;cursor:pointer;white-space:nowrap}
.dt-btn.sec{background:#fff;color:#1A2C45;border:1px solid #1A2C45}
.dt-tarj{display:block;text-align:left;width:100%;padding:12px 14px;border:1px solid #c9d3df;border-left:6px solid #0B7A75;border-radius:10px;background:#fff;cursor:pointer;font:inherit;color:inherit}
.dt-tarj:hover{box-shadow:0 2px 10px rgba(26,44,69,.15)}
.dt-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;font-size:12px}
.dt-chip{padding:2px 9px;border-radius:999px;background:#E8EFF7;color:#1A2C45}
.dt-chip.no{background:#F1F1F1;color:#8a94a3}
.dt-tabla{width:100%;border-collapse:collapse;margin-top:6px}
.dt-tabla th{background:#E8EFF7;color:#1A2C45;text-align:left;font-size:12px;padding:6px 10px}
.dt-tabla td{padding:8px 10px;border-top:1px solid #d7dfe9;font-size:14px;vertical-align:top}
.dt-wrap{overflow-x:auto}
.dt-aviso{margin-top:10px;padding:10px 14px;border-radius:10px;background:#FFF4DF;color:#5c3a00;font-size:14px;border:1px solid #f0d9a8}
`;
function estilos() { if (document.getElementById('dt-estilos')) return; const s = document.createElement('style'); s.id = 'dt-estilos'; s.textContent = CSS; document.head.appendChild(s); }

/** Tabla de datos con encabezado de color. filas = [[rótulo, valorHtml]]. */
export function fichaHtml(titulo, sello, filas, escape) {
  estilos();
  return `<section class="dt-ficha" aria-label="Datos del caso"><div class="dt-ficha-cab"><h3>${escape(titulo)}</h3>${sello || ''}</div>
    <table><tbody>${filas.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<tr><th scope="row">${escape(k)}</th><td>${v}</td></tr>`).join('')}</tbody></table></section>`;
}


/* ------------------------------ Procedencia ------------------------------ */
/** «3 correos de 2 buzones» / «1 solo correo»: de cuántos correos salió la información de un caso. */
export function textoCorreos(cs) {
  const n = (cs || []).length;
  if (!n) return 'Sin correos ligados';
  const bz = [...new Set(cs.map((x) => x.buzon).filter(Boolean))];
  return (n === 1 ? '1 solo correo' : `${n} correos`) + (bz.length ? ` · buzón${bz.length === 1 ? '' : 'es'} ${bz.join(', ')}` : '');
}
const unCorreo = (x, escape) => `${escape(fecha(x.fecha))} · ${x.direccion === 'entrante' ? 'recibido de' : 'enviado a'} ${escape(clip(x.direccion === 'entrante' ? x.de : x.para, 45))} · «${escape(clip(x.asunto, 70))}»${x.buzon ? ' · buzón ' + escape(x.buzon) : ''}`;
/** Bloque «De dónde salió»: cuántos correos leyó el sistema y qué dato salió de cuál. filas = [[rótulo del dato, valor (texto) o '', correo o texto de origen]]. */
export function htmlProcedencia(correos, filas, escape) {
  estilos();
  const cs = correos || [];
  const uno = cs.length === 1;
  const resumen = !cs.length ? 'No hay correos ligados a este caso (se creó o se anotó a mano, o viene de Sedi).'
    : `El sistema leyó <strong>${cs.length} correo${uno ? '' : 's'}</strong>. ${uno ? 'Toda la información sale de ese único correo.' : 'La información sale de varios correos leídos al tiempo.'}`;
  const datos = (filas || []).filter(([, , o]) => o);
  const tDatos = datos.length ? `<div class="dt-wrap"><table class="dt-tabla"><thead><tr><th>Dato</th><th>Salió de</th></tr></thead><tbody>${datos.map(([k, v, o]) => `<tr><td><strong>${escape(k)}</strong>${v ? '<br>' + escape(v) : ''}</td><td>${typeof o === 'string' ? escape(o) : unCorreo(o, escape)}</td></tr>`).join('')}</tbody></table></div>` : '';
  const tCorreos = cs.length ? `<div class="dt-wrap"><table class="dt-tabla"><thead><tr><th>Fecha</th><th>Sentido</th><th>Quién</th><th>Buzón</th><th>Asunto</th><th>Correo</th></tr></thead><tbody>${[...cs].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).map((x) => `<tr><td>${escape(fechaHora(x.fecha))}</td><td>${x.direccion === 'entrante' ? '📥 Recibido' : '📤 Enviado'}</td><td>${escape(clip(x.direccion === 'entrante' ? x.de : x.para, 40))}</td><td>${escape(x.buzon || '')}</td><td>${escape(clip(x.asunto, 90))}</td><td>${x.enlace_drive ? `<a href="${escape(x.enlace_drive)}" target="_blank" rel="noopener noreferrer">Abrir</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '';
  return `<section class="dt-hitos" aria-label="De dónde salió la información"><h3 style="background:#586780">De dónde salió la información</h3><div style="padding:10px 14px"><p style="margin:0 0 6px">${resumen}</p>${tDatos}${tCorreos}</div></section>`;
}
const ROT_ORIGEN = { fecha_aviso: 'Fecha del aviso', solicitante: 'Quién avisó', fecha_entrega: 'Fecha de entrega', plazo: 'Plazo de 21 días', clase: 'Clase (queja o petición)' };
/** Correos que originaron un caso real: los ids guardados en datos.correos_origen; si no los tiene, los del mismo inmueble y tema. */
export async function cargarProcedenciaCaso(supabase, caso) {
  const d = caso.datos || {};
  const ids = Array.isArray(d.correos_origen) ? d.correos_origen : [];
  let cs = [];
  if (caso.correosExtra?.length) cs = caso.correosExtra; // asambleas: los correos que nombran el edificio
  else if (ids.length) {
    const r = await supabase.from('agenda_inmueble_correos').select('*').in('id', ids).order('fecha', { ascending: true });
    cs = r.data || [];
  } else if (d.n_inmueble) {
    const r = await supabase.from('agenda_inmueble_correos').select('*').eq('inmueble_cod', String(d.n_inmueble)).eq('estado', 'activo').order('fecha', { ascending: true }).limit(100);
    cs = (r.data || []).filter((x) => FAMILIA[x.categoria] === caso.tipo && (!caso.contrato_ref || !x.contrato_ref || x.contrato_ref === caso.contrato_ref));
  }
  const od = d.origen_datos || {};
  const filas = Object.entries(od).map(([campo, ref]) => {
    const val = d[campo] && /^\d{4}-\d{2}-\d{2}$/.test(String(d[campo])) ? fecha(d[campo]) : (d[campo] || '');
    if (ref === 'contrato') return [ROT_ORIGEN[campo] || campo, String(val), 'Fecha de vencimiento del contrato (datos del arrendatario en Sedi)'];
    const x = cs.find((c) => String(c.id) === String(ref));
    return [ROT_ORIGEN[campo] || campo, String(val), x || ''];
  });
  return { correos: cs, filas };
}

/* ------------------------------ Lista (tarjetas) ------------------------------ */
export function htmlListaDetectados(lista, escape) {
  estilos();
  const visibles = lista.filter((g) => estadoDe(g.clave).estado !== 'descartado');
  if (!visibles.length) return '';
  return `<section aria-label="Detectados por correo" style="margin-top:16px">
    <h3 style="margin:0">Detectados por correo (${visibles.length})</h3>
    <p class="v-muted" style="margin:2px 0 8px">El lector armó estos casos solo, leyendo los correos. «Por verificar» quiere decir que nadie ha confirmado todavía que esos correos sí son de ese caso. Abra uno, mire «Qué falta» y pulse «Está bien».</p>
    ${porMes(visibles).map(([k, grupo]) => `<details open style="margin-top:12px;border-left:8px solid ${colorMes(k)};background:${colorMes(k)}0D;border-radius:6px;padding:4px 10px 10px"><summary style="cursor:pointer;font-weight:700;font-size:16px;color:${colorMes(k)};text-transform:capitalize;min-height:34px">${escape(rotuloMes(k))} <span style="font-size:13px;font-weight:500;color:#586780">(${grupo.length})</span></summary>
    <div style="display:grid;gap:10px;margin-top:6px">${grupo.map((g) => {
      const ok = estadoDe(g.clave).estado === 'verificado';
      const falta = faltantes(g);
      return `<button type="button" class="dt-tarj" data-det-abrir="${escape(g.clave)}"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${escape(g.titulo)}</strong><span class="dt-sello ${ok ? 'ok' : ''}">${ok ? '✓ Verificado' : 'Por verificar'}</span></div>
        ${falta.length ? `<div style="font-size:13px;margin-top:3px;color:#8F5500">Falta: ${escape(falta.join(' · '))}</div>` : ''}
        <div class="v-muted" style="font-size:13px;margin-top:3px">${escape(textoCorreos(g.correos))} · del ${escape(fecha(g.primero))} al ${escape(fecha(g.ultimo))}</div>
        <div class="dt-chips">${hitosEfectivos(g).map((h) => `<span class="dt-chip ${h.ok ? '' : 'no'}">${h.ok ? '✓' : h.no ? '✗' : '—'} ${escape(h.rotulo)}${h.correo ? ': ' + escape(fecha(h.correo.fecha)) : (h.manual ? ': ' + escape(h.manual) : '')}</span>`).join('')}</div></button>`;
    }).join('')}</div></details>`).join('')}</section>`;
}


/** Detectados SIN inmueble identificado: no entran a la lista principal; van a un bloque cerrado para clasificarlos cuando se pueda. */
export function htmlPorClasificar(lista, escape) {
  estilos();
  const v = lista.filter((g) => estadoDe(g.clave).estado !== 'descartado');
  if (!v.length) return '';
  return `<details aria-label="Por clasificar" style="margin-top:16px;border:1px dashed #c9d3df;border-radius:10px;padding:6px 12px"><summary style="cursor:pointer;font-weight:700;min-height:34px">Por clasificar (${v.length}) <span style="font-size:13px;font-weight:500;color:#586780">· correos que no dicen de qué inmueble son</span></summary>
    <div style="display:grid;gap:8px;margin:8px 0">${v.map((g) => `<button type="button" class="dt-tarj" data-det-abrir="${escape(g.clave)}"><strong>${escape(g.titulo)}</strong><div class="v-muted" style="font-size:13px;margin-top:3px">${escape(textoCorreos(g.correos))} · último ${escape(fecha(g.ultimo))}</div></button>`).join('')}</div></details>`;
}

const MES_N = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
const iso = (a, m, d) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
/** Busca una fecha escrita en el texto («15 de diciembre de 2026», «15/12/2026», «2026-12-15»). Si no trae año, usa el del correo (o el siguiente si ya habría pasado). */
export function fechaEnTexto(txt, recibido) {
  const t = String(txt || '').toLowerCase();
  const r = String(recibido || '').slice(0, 10); const ar = +r.slice(0, 4) || new Date().getFullYear();
  let m = t.match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return iso(m[1], +m[2], +m[3]);
  m = t.match(/(\d{1,2})\s*(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+(?:de|del)\s+(\d{4}))?/);
  if (m) { let a = m[3] ? +m[3] : ar; let f = iso(a, MES_N[m[2]], +m[1]); if (!m[3] && r && f < r.slice(0, 8) + '01' && (Date.parse(r) - Date.parse(f)) / 86400000 > 20) f = iso(a + 1, MES_N[m[2]], +m[1]); return f; }
  m = t.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/); if (m && +m[2] <= 12 && +m[1] <= 31) return iso(m[3], +m[2], +m[1]);
  return '';
}
/** Fecha de la asamblea: la que anotó una persona; si no, la que dice el correo (resumen o asunto). '' si no se sabe. */
export const fechaAsambleaDet = (g) => {
  if (g.tipo !== 'asamblea') return '';
  const man = estadoDe(g.clave).datos?.fecha_asamblea; if (man) return man;
  if (g._fechaCorreo === undefined) {
    g._fechaCorreo = '';
    for (const x of [...g.correos].reverse()) { const f = fechaEnTexto(`${x.asunto} ${x.resumen}`, x.fecha); if (f) { g._fechaCorreo = f; break; } }
  }
  return g._fechaCorreo;
};
export const origenFechaDet = (g) => (estadoDe(g.clave).datos?.fecha_asamblea ? 'anotada' : fechaAsambleaDet(g) ? 'correo' : '');
/** Un caso detectado vestido de caso, para mostrarlo en la misma lista (y filtros) que los casos reales. */
export function comoCaso(g, conFecha = false) {
  const ult = String(g.ultimo || '').slice(0, 10);
  const dd = estadoDe(g.clave).datos || {};
  const d = { n_inmueble: g.cod || '', ciudad: '', recordatorio: dd.recordatorio || '', plazo: dd.plazo || '' };
  if (g.tipo === 'asamblea') d.fecha_asamblea = fechaAsambleaDet(g) || '';
  if (conFecha && g.tipo === 'terminacion') d.fecha_entrega = ult;
  if (conFecha && g.tipo === 'mantenimiento') d.inicio_obra = ult;
  return { id: g.clave, tipo: g.tipo, titulo: g.titulo, copropiedad: g.tipo === 'asamblea' ? g.titulo.replace(/^Asamblea · /, '') : '', contrato_ref: g.contrato, estado: 'detectada', cerrado_en: null, fecha_limite: conFecha && g.tipo === 'pqr' ? ult : null, datos: d, _det: g, _porVerificar: estadoDe(g.clave).estado !== 'verificado', _fechaOrigen: origenFechaDet(g), _pqr: estadoPqrDet(g), ...(g.tipo === 'pqr' && estadoPqrDet(g) !== 'Pendiente de responder' ? { cerrado_en: ult, estado: 'respondido' } : {}) };
}
/** Estado de una PQR detectada: con respuesta nuestra se da por atendida; sin respuesta y de más de 30 días se da por vencida/olvidada (no por abierta). */
export function estadoPqrDet(g, hoy = new Date().toISOString().slice(0, 10)) {
  if (g.tipo !== 'pqr') return '';
  if (g.correos.some((x) => x.direccion === 'saliente')) return 'Respondida';
  const dias = Math.round((Date.parse(hoy) - Date.parse(String(g.ultimo).slice(0, 10))) / 86400000);
  return dias > 30 ? 'Sin respuesta registrada (más de 30 días)' : 'Pendiente de responder';
}
export const visibleDet = (g) => estadoDe(g.clave).estado !== 'descartado';

/** Agrupa por mes: las asambleas por la fecha en que serán; lo demás por el último correo (el más reciente primero). */
function porMes(lista) {
  const m = new Map();
  lista.forEach((g) => { const k = g.tipo === 'asamblea' ? claveMes(fechaAsambleaDet(g)) : claveMes(String(g.ultimo || '').slice(0, 10)); if (!m.has(k)) m.set(k, []); m.get(k).push(g); });
  return [...m.entries()].sort((a, b) => (a[0] === 'sin-fecha') - (b[0] === 'sin-fecha') || b[0].localeCompare(a[0]));
}

/* ------------------------------ Detalle ------------------------------ */
const ltDet = { caso: null, filtro: 'todo', pruebas: false, busca: '', abierto: null };

export function htmlDetalleDetectado(g, escape) {
  estilos();
  const est = estadoDe(g.clave); const d = est.datos;
  const ok = est.estado === 'verificado';
  const hef = hitosEfectivos(g); const falta = faltantes(g);
  const sello = `<span class="dt-sello ${ok ? 'ok' : ''}">${ok ? '✓ Verificado' : 'Por verificar'}</span>`;
  const f = fichaHtml(g.titulo, sello, [
    ['Tipo de caso', escape(UNO[g.tipo])],
    ['Inmueble', g.cod ? escape(rotuloInmueble(g.cod)) : '<span class="dt-falta">Sin asignar: falta saber a qué inmueble pertenece</span>'],
    ['Contrato', g.contrato ? escape(g.contrato) : '<span class="dt-falta">Sin contrato</span>'],
    ['Primer correo', escape(fecha(g.primero))],
    ['Último movimiento', escape(fecha(g.ultimo))],
    ['Correos leídos', String(g.correos.length)],
    ...(g.tipo === 'asamblea' ? [['Fecha de la asamblea', d.fecha_asamblea ? escape(fecha(d.fecha_asamblea)) : '<span class="dt-falta">Sin fecha: anótela abajo</span>'], ['Quién asistirá por la empresa', d.asistente ? escape(d.asistente) : '<span class="dt-falta">Sin asignar</span>']] : []),
  ], escape);
  const que = ok ? '' : `<div class="dt-aviso"><strong>¿Qué es «por verificar»?</strong> El lector armó este caso solo con los correos. Usted debe confirmar que los correos de abajo sí son de este caso${falta.length ? ' y completar lo que falta: <strong>' + escape(falta.join(', ')) + '</strong>' : ''}. Luego pulse «Está bien».</div>`;
  const completar = g.tipo === 'asamblea' ? `<section class="dt-hitos" aria-label="Completar datos"><h3 style="background:#8F5500">Complete lo que el lector no pudo saber</h3>
    <form id="det-form" style="padding:12px 14px;display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
      <label class="v-field">Fecha de la asamblea<input id="det-fecha" class="v-input" type="date" value="${escape(d.fecha_asamblea || '')}"></label>
      <label class="v-field">¿Quién asistirá por la empresa?<input id="det-asistente" class="v-input" list="det-asesores" maxlength="80" value="${escape(d.asistente || '')}" placeholder="Nombre de la persona"><datalist id="det-asesores">${ctxDet.asesores.map((n) => `<option value="${escape(n)}">`).join('')}</datalist></label>
      <label class="v-field">¿Se avisó al propietario?<select id="det-avisado" class="v-input">${['pendiente', 'si', 'no'].map((v) => `<option value="${v}" ${(d.propietario_avisado || 'pendiente') === v ? 'selected' : ''}>${{ pendiente: 'Pendiente / no sé', si: 'Sí', no: 'No' }[v]}</option>`).join('')}</select></label>
      <label class="v-field">¿El propietario dio poder o autorización?<select id="det-poder" class="v-input">${['pendiente', 'si', 'no'].map((v) => `<option value="${v}" ${(d.poder || 'pendiente') === v ? 'selected' : ''}>${{ pendiente: 'Pendiente / no sé', si: 'Sí', no: 'No' }[v]}</option>`).join('')}</select></label>
      <div style="grid-column:1/-1"><button type="submit" class="dt-btn">Guardar estos datos</button> <span id="det-msg" class="v-muted" role="status"></span></div>
    </form></section>` : '';
  const filasHitos = hef.map((h) => `<div class="dt-hito"><span class="dt-ic" aria-hidden="true">${h.ok ? '✅' : h.no ? '🚫' : '⬜'}</span>
      <div><strong>${escape(h.rotulo)}</strong>${h.correo ? `<small>${escape(fechaHora(h.correo.fecha))} · ${h.correo.direccion === 'entrante' ? 'Recibido de' : 'Enviado a'} ${escape(clip(h.correo.direccion === 'entrante' ? h.correo.de : h.correo.para, 50))}</small><small>${escape(clip(h.correo.resumen, 220))}</small>` : (h.manual ? `<small>${escape(h.manual)} · ${escape(h.nota || 'anotado por una persona')}</small>` : '<small class="dt-falta">No aparece en los correos leídos.</small>')}</div>
      <div>${h.correo && h.correo.enlace_drive ? `<a class="dt-btn" href="${escape(h.correo.enlace_drive)}" target="_blank" rel="noopener noreferrer">Abrir correo</a>` : ''}</div></div>`).join('');
  const tabla = `<div class="dt-wrap"><table class="dt-tabla"><thead><tr><th>Fecha</th><th>Sentido</th><th>Quién</th><th>Buzón</th><th>Asunto</th><th>Qué dice</th><th>Correo</th></tr></thead><tbody>${[...g.correos].reverse().map((x) => `<tr><td>${escape(fechaHora(x.fecha))}</td><td>${x.direccion === 'entrante' ? '📥 Recibido' : '📤 Enviado'}</td><td>${escape(clip(x.direccion === 'entrante' ? x.de : x.para, 40))}</td><td>${escape(x.buzon || '')}</td><td>${escape(clip(x.asunto, 80))}</td><td>${escape(clip(x.resumen, 200))}</td><td>${x.enlace_drive ? `<a href="${escape(x.enlace_drive)}" target="_blank" rel="noopener noreferrer">Abrir</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  const hoyD = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  const balon = htmlBalon(balonDetectado(g, hoyD, estadoPqrDet(g, hoyD)), escape, { recordatorio: d.recordatorio || '', plazo: d.plazo || '', hoy: hoyD });
  return `${balon}${f}${que}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="dt-btn" data-det-ok>✓ Está bien, verificado</button><button type="button" class="dt-btn sec" data-det-no>No es un caso, quitar</button>${ok ? '<button type="button" class="dt-btn sec" data-det-deshacer>Volver a «por verificar»</button>' : ''}</div>
    <p id="det-error" class="v-error" role="alert" hidden></p>
    ${htmlProcedencia(g.correos, hef.map((h) => [h.rotulo, '', h.correo]), escape)}
    <section class="dt-hitos" aria-label="Qué pasó y cuándo"><h3>Qué pasó y cuándo</h3>${filasHitos}</section>
    ${completar}
    <section class="dt-hitos" aria-label="Todos los correos"><h3 style="background:#1A2C45">Todos los correos</h3><div style="padding:6px 8px">${tabla}</div></section>
    <div id="det-linea"></div>`;
}

export function enlazarDetalleDetectado(el, g, escape, volver, repintar) {
  montarLineaTiempo(el.querySelector('#det-linea'), g.correos.map(eventoDeCorreo), Object.assign(ltDet, ltDet.caso === g.clave ? {} : { caso: g.clave, filtro: 'todo', pruebas: false, busca: '', abierto: null }), escape);
  const aviso = (m) => { const e = el.querySelector('#det-error'); if (e && m) { e.hidden = false; e.textContent = m; } };
  enlazarBalon(el, (v) => guardarEstado(g.clave, g.tipo, { datos: v }), repintar);
  const ok = el.querySelector('[data-det-ok]'); if (ok) ok.onclick = async () => { aviso(await guardarEstado(g.clave, g.tipo, { estado: 'verificado' })); repintar(); };
  const no = el.querySelector('[data-det-no]'); if (no) no.onclick = async () => { aviso(await guardarEstado(g.clave, g.tipo, { estado: 'descartado' })); volver(); };
  const des = el.querySelector('[data-det-deshacer]'); if (des) des.onclick = async () => { aviso(await guardarEstado(g.clave, g.tipo, { estado: 'por_verificar' })); repintar(); };
  const form = el.querySelector('#det-form');
  if (form) form.onsubmit = async (ev) => {
    ev.preventDefault();
    const m = await guardarEstado(g.clave, g.tipo, { datos: { fecha_asamblea: el.querySelector('#det-fecha').value, asistente: el.querySelector('#det-asistente').value.trim(), propietario_avisado: el.querySelector('#det-avisado').value, poder: el.querySelector('#det-poder').value } });
    if (m) return aviso(m);
    repintar();
  };
}
