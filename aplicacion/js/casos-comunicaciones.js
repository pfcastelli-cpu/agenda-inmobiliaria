// Panel «Comunicaciones» de la ficha de una terminación: cartas al arrendatario y aviso al propietario.
// Flujo: botón sugerido → carta redactada (editable por párrafos) → revisión → envío con confirmación → historial con copia exacta.
// El envío real lo hace la función del servidor `enviar-comunicacion-caso` (pendiente de construir): ella manda el correo desde
// solicitudes@, resuelve el nombre real del destinatario, y guarda la fila en agenda_casos_comunicaciones. Esta pantalla nunca
// tiene correos ni nombres de clientes. Mientras el modo de pruebas esté activo, todo correo va solo a la dirección de pruebas.
import { PLANTILLAS, borrador, cartaHTML } from './casos-cartas.js';
import { revisarTexto } from './casos-informes.js';
import { revisarRedaccion } from './casos-ia.js';
import { clasificarTerminacion } from './casos-inmuebles.js';
import { ubicacionCaso } from './casos-direcciones.js';
import { datosCartaHTML, enlazarDatosCarta } from './casos-contrato.js';
import { resumenEvidencia } from './casos-evidencia.js';

const ROL = { arrendatario: 'el arrendatario', propietario: 'el propietario' };
const DECISION = { pendiente: ['Esperando respuesta', '#8F5500', '#FFF4DF'], acepta: ['Autorizó', '#0B7A75', '#E3F4F3'], rechaza: ['No autorizó', '#9B1C1C', '#FCE8E8'], sin_respuesta: ['Sin respuesta', '#4F5B6C', '#EEF1F5'] };
const fechaHora = (iso) => (iso ? new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : '');
const hoy = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
const insignia = (t, fg, bg) => `<span style="display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;color:${fg};background:${bg}">${t}</span>`;

export async function cargarComunicaciones(supabase, casoId) {
  const { data } = await supabase.from('agenda_casos_comunicaciones').select('*').eq('caso_id', casoId).order('creado_en', { ascending: false });
  return data || [];
}

const datosCarta = (caso) => {
  const d = caso.datos || {};
  return { inmueble: ubicacionCaso(caso) || '[inmueble]', fechaAviso: d.fecha_aviso, fechaEntrega: d.fecha_entrega, fechaVencimiento: d.fecha_vencimiento, clasificacion: clasificarTerminacion(d).clave };
};
const avisoPropietario = (caso) => (caso.datos || {}).solicitante === 'Propietario';
const sugerida = (caso) => (avisoPropietario(caso) ? null : {  segura: 'entrega_a_tiempo', acuerdo: 'entrega_a_tiempo', extemporanea: 'renovado_820' }[clasificarTerminacion(caso.datos || {}).clave] || null);
const enviadas = (rows, pl) => (pl === 'otra' ? [] : rows.filter((r) => r.estado === 'enviada' && r.plantilla === pl));
/** A quién va la carta abierta: las plantillas fijas traen su destinatario; la respuesta libre ('otra') lo elige la persona. */
const destDe = (st) => (st.clave === 'otra' ? st.destinatario || 'arrendatario' : PLANTILLAS[st.clave].destinatario);
const destPorDefecto = (caso) => ((caso.datos || {}).solicitante === 'Propietario' ? 'propietario' : 'arrendatario');

function queFalta(rows, caso) {
  const arr = rows.filter((r) => r.estado === 'enviada' && r.destinatario === 'arrendatario');
  const prop = enviadas(rows, 'aviso_propietario');
  const ev = caso.evidencia;
  if (!arr.length && !prop.length && ev && (ev.propietario || ev.arrendatario)) return { icono: '✔', texto: `Desde esta pantalla no se ha enviado carta, pero por correo ya se escribió. ${resumenEvidencia(ev)}`, tono: '#0B5E5A', fondo: '#E3F4F3' };
  if (!arr.length && !prop.length) return { icono: '•', texto: avisoPropietario(caso) ? 'El aviso lo dio el propietario. Aún no se ha enviado carta desde esta pantalla.' : sugerida(caso) ? 'Aún no se ha enviado carta desde esta pantalla.' : 'Complete las fechas de abajo para saber cuál carta corresponde.', tono: '#1A2C45', fondo: '#E6ECF5' };
  if (arr.length && !prop.length && ev?.propietario) return { icono: '✔', texto: `Carta enviada al arrendatario el ${fechaHora(arr[0].enviada_en)}. Al propietario ya se le escribió por correo.`, tono: '#0B5E5A', fondo: '#E3F4F3' };
  if (arr.length && !prop.length) return { icono: '⚠', texto: `Carta enviada al arrendatario el ${fechaHora(arr[0].enviada_en)}. Falta avisar al propietario.`, tono: '#8F5500', fondo: '#FFF4DF' };
  if (!arr.length) return { icono: '⚠', texto: 'Se avisó al propietario, pero falta enviar la carta al arrendatario.', tono: '#8F5500', fondo: '#FFF4DF' };
  const dec = prop[0].propietario_decision || 'pendiente';
  return { icono: dec === 'acepta' ? '✔' : '•', texto: `Todo enviado. Propietario: ${DECISION[dec][0].toLowerCase()}.`, tono: DECISION[dec][1], fondo: DECISION[dec][2] };
}

export function panelHTML(caso, rows, st, escape, modoPruebas = true) {
  const falta = queFalta(rows, caso); const sug = sugerida(caso);
  const tarjeta = ({ attr, titulo, para, ayuda, accion, rec, abierta, ya }) => `<div style="display:flex;flex-direction:column;gap:6px;border:2px solid ${rec || abierta ? '#1A2C45' : 'var(--v-line)'};border-radius:12px;padding:12px;background:${abierta ? '#EEF3FA' : '#fff'}">
      ${rec ? '<span style="align-self:flex-start;font-size:12px;font-weight:700;color:#fff;background:#0B7A75;border-radius:999px;padding:2px 10px">Recomendada para este caso</span>' : ''}
      <strong style="font-size:16px">${escape(titulo)}</strong><span class="v-muted" style="font-size:13px">Le llega a: <b>${para}</b>. ${escape(ayuda)}</span>
      ${ya ? `<span style="font-size:13px;font-weight:700;color:#0B5E5A">✓ Ya se envió el ${escape(fechaHora(ya.enviada_en))}</span>` : ''}
      <button type="button" class="v-btn ${rec || abierta ? 'v-primary' : ''}" style="margin-top:auto;width:100%;min-height:48px" ${attr}>${abierta ? 'Abierta abajo ↓' : accion}</button></div>`;
  const carta = (clave) => { const p = PLANTILLAS[clave]; return tarjeta({ attr: `data-com-abrir="${clave}"`, titulo: p.boton, para: `el ${p.destinatario}`, ayuda: p.ayuda, accion: 'Ver y preparar esta carta →', rec: clave === sug, abierta: st.clave === clave, ya: enviadas(rows, clave)[0] }); };
  const esTerm = caso.tipo === 'terminacion';
  const porPropietario = esTerm && avisoPropietario(caso);
  const delArr = ['entrega_a_tiempo', 'renovado_820'];
  const principales = !esTerm || porPropietario ? [] : [...(sug ? [sug] : delArr), 'aviso_propietario'];
  const otras = !esTerm || porPropietario ? [] : delArr.filter((k) => !principales.includes(k));
  const libre = tarjeta({ attr: 'data-com-responder', titulo: 'Escribir otra respuesta', para: 'quien usted elija', ayuda: 'Usted dice qué quiere contestar, la IA escribe el borrador y usted lo corrige.', accion: '✍ Escribir respuesta →', rec: !esTerm, abierta: st.clave === 'otra' });
  const rejilla = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;margin-top:8px';
  return `<div class="v-card" id="com-panel" style="margin-top:12px;padding:16px;border:1px solid var(--v-line);border-radius:12px">
    <h3>Comunicaciones</h3>
    ${caso.tipo === 'terminacion' ? `<div role="status" style="margin:8px 0;padding:10px 12px;border-radius:10px;background:${falta.fondo};color:${falta.tono};font-weight:600">${falta.icono} ${escape(falta.texto)}</div>` : ''}
    <div id="com-aviso" role="status" style="font-weight:600;color:#0B7A75">${st.aviso ? escape(st.aviso) : ''}</div>
    ${modoPruebas ? '<div style="margin:6px 0;padding:6px 10px;border-radius:8px;background:#FFF1D6;color:#7A4B00;font-size:13px"><strong>Modo de pruebas:</strong> nada llega a clientes; todo va a la dirección de pruebas.</div>' : ''}
    ${esTerm ? datosCartaHTML(caso, escape) : ''}
    <h4 style="margin:16px 0 0">Qué quiere enviar</h4>
    <p class="v-muted" style="margin:2px 0 0;font-size:13px">Cada botón abre el correo ya redactado para que lo revise. Nada se envía hasta que usted pulse «Enviar» y confirme.</p>
    ${porPropietario ? '<p class="v-note" style="margin:8px 0 0">El aviso lo dio el propietario. Las cartas listas son para cuando avisa el arrendatario, por eso no se ofrecen. Si el dato está mal, cámbielo arriba en «Quién avisó».</p>' : ''}
    <div style="${rejilla}">${principales.map(carta).join('')}${libre}</div>
    ${otras.length ? `<details style="margin-top:8px" ${otras.includes(st.clave) ? 'open' : ''}><summary style="cursor:pointer;min-height:36px;font-size:14px">Ver la otra carta (según las fechas no corresponde)</summary><div style="${rejilla}">${otras.map(carta).join('')}</div></details>` : ''}
    ${st.clave ? editorHTML(caso, st, escape) : ''}
    <h4 style="margin:18px 0 6px">Historial</h4>
    ${rows.length ? `<ul style="list-style:none;padding:0;margin:0;display:grid;gap:8px">${rows.map((r) => {
      const dec = r.plantilla === 'aviso_propietario' && r.estado === 'enviada' ? insignia(...[DECISION[r.propietario_decision || 'pendiente'][0], DECISION[r.propietario_decision || 'pendiente'][1], DECISION[r.propietario_decision || 'pendiente'][2]]) : '';
      const est = r.estado === 'prueba' ? insignia('Prueba', '#1A2C45', '#E6ECF5') : r.estado === 'borrador' ? insignia('Borrador', '#4F5B6C', '#EEF1F5') : insignia('Enviada', '#0B7A75', '#E3F4F3');
      return `<li style="border:1px solid var(--v-line);border-radius:10px;padding:10px 12px"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><strong>${escape(PLANTILLAS[r.plantilla]?.boton || r.plantilla)}</strong>${est}${dec}</div>
        <div class="v-muted" style="font-size:13px;margin-top:4px">Para ${ROL[r.destinatario] || r.destinatario}${r.correo_mascara ? ' (' + escape(r.correo_mascara) + ')' : ''} · ${escape(fechaHora(r.enviada_en || r.creado_en))}</div>
        <details style="margin-top:6px"><summary style="cursor:pointer;min-height:32px">Ver copia exacta del correo</summary><div class="v-note" style="margin:6px 0">Copia de lo que se envió. No se puede editar.</div><iframe sandbox="allow-same-origin" title="Copia del correo enviado" srcdoc="${escape(r.cuerpo_html)}" style="width:100%;height:520px;border:1px solid var(--v-line);border-radius:10px;background:#fff"></iframe></details></li>`;
    }).join('')}</ul>` : '<p class="v-muted">Aún no se ha enviado nada en este caso.</p>'}
  </div>`;
}

function armar(caso, st) {
  const c = { clave: st.clave, destinatario: destDe(st), asunto: st.asunto, secciones: st.secciones };
  const dest = c.destinatario;
  return cartaHTML(c, { saludo: dest === 'propietario' ? 'Estimado(a) propietario(a)' : 'Estimado(a) arrendatario(a)', inmueble: datosCarta(caso).inmueble, fechaCarta: hoy(), enlaces: dest === 'propietario' ? { acepta: '#', hablar: '#', rechaza: '#' } : null, contacto: {} }, { base: (typeof location !== 'undefined' ? location.origin : '') + '/' }); // dirección absoluta: sirve en el correo real y en la vista aislada
}

function revisar(st) {
  const texto = [st.asunto, ...st.secciones.filter((s) => s.activa !== false).map((s) => s.texto)].join('\n\n');
  const probs = revisarTexto(texto, 'carta');
  if (st.clave === 'otra' && !st.secciones.some((x) => x.activa !== false && String(x.texto).trim())) probs.unshift({ tipo: 'datos', bloquea: true, mensaje: 'Escriba el mensaje o pida a la IA que lo redacte.', fragmento: '' });
  if (!String(st.asunto).trim()) probs.unshift({ tipo: 'datos', bloquea: true, mensaje: 'Falta el asunto del correo.', fragmento: '' });
  const huecos = [...new Set((texto.match(/\[[^\]\n]{1,30}\]/g) || []))];
  if (huecos.length) probs.unshift({ tipo: 'datos', bloquea: true, mensaje: 'Faltan datos por completar en el texto: ' + huecos.join(', ') + '. Complételos en el caso o escríbalos aquí.', fragmento: '' });
  return probs;
}

function editorHTML(caso, st, escape) {
  const p = PLANTILLAS[st.clave]; const probs = revisar(st);
  const bloq = probs.filter((x) => x.bloquea); const avisos = probs.filter((x) => !x.bloquea);
  const NOM = { ortografia: 'Ortografía', redaccion: 'Redacción', juridico: 'Jurídico', datos: 'Datos', tono: 'Tono' };
  const motivo = bloq.length ? 'Corrija lo marcado «debe corregirse».' : (avisos.length && !st.forzar ? 'Hay avisos: corríjalos o marque «enviar de todos modos».' : '');
  const ya = enviadas(st.rows || [], st.clave)[0];
  return `<div id="com-editor" style="margin-top:14px;border-top:2px solid var(--v-line);padding-top:12px">
    <h4 style="margin:0 0 4px">${escape(p.boton)}</h4><p class="v-note">Va ${ROL[destDe(st)].replace('el ', 'al ')}. Puede cambiar cualquier párrafo${st.clave === 'otra' ? '' : '; apague los opcionales si no los quiere'}.</p>
    ${st.clave === 'otra' ? redactorHTML(st, escape) : ''}
    ${ya ? `<div class="v-error" role="alert" style="margin:8px 0">Esta carta ya se envió el ${escape(fechaHora(ya.enviada_en))}. Si la envía de nuevo, quedará como recordatorio ligado a la anterior.</div>` : ''}
    <label class="v-field">Asunto del correo<input id="com-asunto" class="v-input" value="${escape(st.asunto)}" maxlength="200"></label>
    <div style="display:grid;gap:10px;margin-top:10px">${st.secciones.map((s, i) => `<div style="border:1px solid var(--v-line);border-radius:10px;padding:10px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong style="font-size:14px">${escape(s.titulo)}</strong>${s.opcional ? `<label style="display:flex;gap:6px;align-items:center;min-height:32px"><input type="checkbox" data-com-activa="${i}" ${s.activa !== false ? 'checked' : ''}> Incluir este párrafo</label>` : ''}</div>
      <textarea class="v-input" data-com-texto="${i}" rows="4" style="width:100%;min-height:100px;margin-top:6px;font-size:16px" ${s.activa === false ? 'disabled' : ''}>${escape(s.texto)}</textarea></div>`).join('')}</div>
    <div class="v-note" style="margin-top:12px"><strong>Revisión de los textos</strong></div>
    <div id="com-rev" aria-live="polite" style="display:grid;gap:6px;margin-top:6px">${probs.length ? probs.map((x) => `<div style="font-size:13px;border-radius:8px;padding:8px 10px;background:${x.bloquea ? '#FDECEA' : '#FFF1D6'};color:${x.bloquea ? '#8A1C14' : '#7A4B00'}"><strong>${NOM[x.tipo]}${x.bloquea ? ' (debe corregirse)' : ' (aviso)'}:</strong> ${escape(x.mensaje)}${x.fragmento ? ` <em>(«${escape(x.fragmento)}»)</em>` : ''}</div>`).join('') : '<div style="font-size:13px;border-radius:8px;padding:8px 10px;background:#E3F5F2;color:#0B5E5A">La revisión básica no encontró alertas. No reemplaza la revisión de una persona.</div>'}</div>
    <div style="margin-top:10px"><button type="button" class="v-btn" id="com-ia" style="min-height:44px">✨ Revisar redacción y ortografía con IA</button> <span class="v-muted" style="font-size:13px">Solo lee el texto de la carta (sin nombres ni datos personales) y sugiere cambios. Usted decide si los aplica.</span></div>
    <div id="com-ia-res" aria-live="polite">${iaHTML(st, escape)}</div>
    <details style="margin-top:12px" open><summary style="cursor:pointer;min-height:36px;font-weight:600">Vista previa del correo</summary><iframe sandbox="allow-same-origin" title="Vista previa de la carta" srcdoc="${escape(armar(caso, st))}" style="width:100%;height:560px;border:1px solid var(--v-line);border-radius:10px;background:#fff;margin-top:6px"></iframe></details>
    ${avisos.length && !bloq.length ? `<label style="display:flex;gap:8px;align-items:center;margin-top:10px;min-height:40px"><input type="checkbox" id="com-forzar" ${st.forzar ? 'checked' : ''}> Entiendo los avisos y quiero enviar de todos modos</label>` : ''}
    <p id="com-motivo" role="status" style="color:#8A1C14;font-size:13px;margin:8px 0 0">${escape(motivo)}</p>
    <div id="com-confirmar" style="margin-top:6px"></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button type="button" class="v-btn v-quiet" id="com-prueba" style="min-height:48px" ${bloq.length ? 'disabled' : ''}>Enviarme una prueba</button><button type="button" class="v-btn v-primary" id="com-enviar" style="min-height:48px" ${motivo ? 'disabled' : ''}>Enviar ${destDe(st) === 'propietario' ? 'al propietario' : 'al arrendatario'}</button><button type="button" class="v-btn v-quiet" id="com-cerrar" style="min-height:48px">Cerrar</button></div>
    <div id="com-msg" role="status" class="v-note" style="margin-top:8px"></div></div>`;
}

function redactorHTML(st, escape) {
  const r = st.redactor || {};
  return `<div style="margin:10px 0;padding:12px;border:2px solid #0B7A75;border-radius:12px;background:#F2FAF9">
    <strong>Paso 1 · Dígale a la IA qué quiere responder</strong>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;align-items:flex-end">
      <label class="v-field">¿A quién le responde?<select id="com-dest" class="v-input"><option value="arrendatario" ${destDe(st) === 'arrendatario' ? 'selected' : ''}>Al arrendatario</option><option value="propietario" ${destDe(st) === 'propietario' ? 'selected' : ''}>Al propietario</option></select></label>
    </div>
    <label class="v-field" style="margin-top:8px">Qué quiere decirle (en sus palabras; puede dejarlo vacío y la IA responde a lo último que llegó)<textarea id="com-instruccion" class="v-input" rows="3" maxlength="800" style="width:100%;font-size:16px" placeholder="Ej.: Dígale que ya recibimos su solicitud, que el arquitecto visitará esta semana y que le confirmamos el día.">${escape(r.instruccion || '')}</textarea></label>
    <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button type="button" class="v-btn v-primary" id="com-redactar" style="min-height:46px" ${r.cargando ? 'disabled' : ''}>✨ ${r.cargando ? 'Redactando…' : 'Redactar con IA'}</button><span id="com-redactor-msg" role="status" class="v-note">${escape(r.mensaje || 'La IA solo escribe un borrador; no se envía nada hasta que usted lo apruebe.')}</span></div>
    <div style="margin-top:8px"><button type="button" class="v-btn v-quiet" id="com-mas" style="min-height:40px">＋ Agregar un párrafo en blanco</button></div>
  </div>`;
}

const NOM_IA = { ortografia: 'Ortografía', redaccion: 'Redacción', tono: 'Tono', juridico: 'Jurídico' };
function iaHTML(st, escape) {
  if (!st.ia) return '';
  if (st.ia.cargando) return '<p class="v-note" role="status">La IA está revisando el texto…</p>';
  if (st.ia.error) return `<p class="v-note" role="status">${escape(st.ia.error)}</p>`;
  const bloques = st.ia.items.map((it) => {
    const cambio = it.ia && it.ia.texto_sugerido && it.ia.texto_sugerido.trim() !== it.original.trim();
    const avisos = (it.ia && it.ia.avisos) || [];
    if (!cambio && !avisos.length) return `<div style="font-size:13px;padding:8px 10px;border-radius:8px;background:#E3F4F3;color:#0B6661">✓ ${escape(it.rotulo)}: sin observaciones.</div>`;
    return `<div style="border:1px solid #c9d3df;border-radius:10px;padding:10px;background:#fff"><strong>${escape(it.rotulo)}</strong>
      ${avisos.map((a) => `<div style="font-size:13px;margin-top:4px"><b>${escape(NOM_IA[a.tipo] || 'Nota')}:</b> ${escape(a.mensaje)}${a.fragmento ? ' <i>«' + escape(a.fragmento) + '»</i>' : ''}</div>`).join('')}
      ${cambio ? `<div style="margin-top:6px;font-size:14px;white-space:pre-wrap;background:#F2F5F9;border-radius:8px;padding:8px">${escape(it.ia.texto_sugerido)}</div><button type="button" class="v-btn v-primary" data-com-aplicar="${it.i}" style="margin-top:6px;min-height:40px">Usar esta versión</button>` : ''}</div>`;
  }).join('');
  return `<div style="display:grid;gap:8px;margin-top:8px"><div class="v-note"><strong>Sugerencias de la IA</strong> (preliminares)${st.ia.modelo ? ' · ' + escape(st.ia.modelo) : ''}</div>${bloques}</div>`;
}

/** Estado de la pantalla (por caso abierto). */
export const nuevoEstado = () => ({ clave: null, asunto: '', secciones: [], forzar: false, enviando: false, rows: [] });

/** Pinta el panel dentro de `host` y lo mantiene vivo. Al escribir solo se repinta el panel (sin ir al servidor) y se conserva el cursor.
 *  alEnviar(): se llama después de un envío correcto para recargar el historial. */
export function montarPanel(host, ctx, caso, rows, st, alEnviar) {
  const repintar = () => {
    const a = document.activeElement; const clave = a && host.contains(a) ? (a.id ? '#' + a.id : a.dataset?.comTexto != null ? `[data-com-texto="${a.dataset.comTexto}"]` : null) : null;
    const sel = clave && a.selectionStart != null ? [a.selectionStart, a.selectionEnd] : null;
    host.innerHTML = panelHTML(caso, rows, st, ctx.escape, ctx.modoPruebas !== false);
    enlazar(host, ctx, caso, rows, st, repintar, alEnviar);
    if (clave) { const n = host.querySelector(clave); if (n) { n.focus(); if (sel && n.setSelectionRange) n.setSelectionRange(sel[0], sel[1]); } }
  };
  repintar();
}

function enlazar(el, ctx, caso, rows, st, repintar, alEnviar) {
  const $ = (s) => el.querySelector(s);
  const aEditor = () => el.querySelector('#com-editor')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  enlazarDatosCarta(el, ctx, caso, clasificarTerminacion, () => { Object.assign(st, nuevoEstado()); st.aviso = 'Datos guardados. Las cartas ya usan las fechas nuevas.'; ctx.recargarCaso?.(); });
  el.querySelectorAll('[data-com-abrir]').forEach((b) => {
    b.onclick = () => { const b0 = borrador(b.dataset.comAbrir, datosCarta(caso)); Object.assign(st, { clave: b0.clave, asunto: b0.asunto, secciones: b0.secciones, forzar: false, rows }); repintar(); aEditor(); };
  });
  el.querySelectorAll('[data-com-responder]').forEach((b) => {
    b.onclick = () => { Object.assign(st, { clave: 'otra', destinatario: destPorDefecto(caso), asunto: '', secciones: [{ id: 'r1', titulo: 'Párrafo 1', texto: '', activa: true }], forzar: false, rows, ia: null, redactor: {} }); st.asunto = `Respuesta a su mensaje · ${datosCarta(caso).inmueble}`; repintar(); aEditor(); };
  });
  if (st.aviso && !st.clave) { const a = $('#com-aviso'); if (a) a.textContent = st.aviso; delete st.aviso; }
  if (!st.clave) return;
  st.rows = rows;
  const leer = () => { st.asunto = $('#com-asunto').value; el.querySelectorAll('[data-com-texto]').forEach((t) => { st.secciones[+t.dataset.comTexto].texto = t.value; }); };
  let t; const diferido = () => { clearTimeout(t); t = setTimeout(() => { leer(); repintar(true); }, 600); };
  $('#com-asunto').oninput = diferido;
  el.querySelectorAll('[data-com-texto]').forEach((x) => { x.oninput = diferido; });
  el.querySelectorAll('[data-com-activa]').forEach((x) => { x.onchange = () => { leer(); st.secciones[+x.dataset.comActiva].activa = x.checked; repintar(true); }; });
  if ($('#com-forzar')) $('#com-forzar').onchange = (e) => { st.forzar = e.target.checked; repintar(true); };
  if (st.clave === 'otra') {
    $('#com-dest').onchange = (e) => { leer(); st.destinatario = e.target.value; repintar(); };
    $('#com-mas').onclick = () => { leer(); st.secciones.push({ id: 'r' + (st.secciones.length + 1), titulo: 'Párrafo ' + (st.secciones.length + 1), texto: '', activa: true }); repintar(); };
    $('#com-redactar').onclick = async () => {
      leer(); st.redactor = { ...(st.redactor || {}), instruccion: $('#com-instruccion').value, cargando: true, mensaje: 'La IA está escribiendo el borrador…' }; repintar();
      const { data, error } = await ctx.supabase.functions.invoke('redactar-respuesta-caso', { body: { caso_id: caso.id, destinatario: destDe(st), instruccion: st.redactor.instruccion } });
      st.redactor.cargando = false;
      if (error || !data || !data.ok) {
        const m = data && data.motivo;
        st.redactor.mensaje = m === 'sin_clave' ? 'Falta la clave de IA de la empresa (Trámites → Ajustes de IA). Mientras tanto puede escribir el mensaje a mano.' : m === 'apagada' ? 'La IA está apagada en los ajustes. Puede escribir el mensaje a mano.' : 'La IA no pudo redactar ahora. Intente de nuevo o escriba el mensaje a mano.';
      } else {
        const r = data.resultado; st.asunto = r.asunto || st.asunto; st.secciones = r.parrafos.map((t, i) => ({ id: 'r' + (i + 1), titulo: 'Párrafo ' + (i + 1), texto: t, activa: true }));
        st.ia = null; st.redactor.mensaje = 'Borrador listo' + (data.modelo ? ' (' + data.modelo + ')' : '') + '. Léalo, corríjalo si hace falta y revise abajo antes de enviar.';
      }
      repintar();
    };
  }
  $('#com-ia').onclick = async () => {
    leer();
    const partes = [['Asunto', st.asunto, -1], ...st.secciones.map((x, i) => [x.titulo || 'Párrafo ' + (i + 1), x.texto, i]).filter((_, i) => st.secciones[i].activa !== false)];
    st.ia = { cargando: true }; repintar();
    const res = await Promise.all(partes.map(async ([rotulo, texto, i]) => ({ rotulo, original: texto, i, ...(await revisarRedaccion(ctx.supabase, ctx.empresaId, texto, 'carta')) })));
    const motivo = res.find((r) => r.motivo)?.motivo;
    if (res.every((r) => !r.ia)) st.ia = { error: motivo === 'datos' ? 'El texto tiene datos personales o huecos sin completar; no se envió a la IA. Complételos y vuelva a intentar.' : motivo === 'sin_clave' ? 'Falta la clave de IA de la empresa (Ajustes de IA).' : motivo === 'apagada' ? 'La IA está apagada en los ajustes.' : 'La IA no pudo responder ahora. Quedó la revisión básica de arriba.' };
    else st.ia = { items: res.map((r) => ({ rotulo: r.rotulo, original: r.original, i: r.i, ia: r.ia })), modelo: res.find((r) => r.modelo)?.modelo };
    repintar();
  };
  el.querySelectorAll('[data-com-aplicar]').forEach((b) => {
    b.onclick = () => { const i = +b.dataset.comAplicar; const it = st.ia.items.find((x) => x.i === i); if (!it) return; if (i === -1) st.asunto = it.ia.texto_sugerido.trim(); else st.secciones[i].texto = it.ia.texto_sugerido.trim(); st.ia.items = st.ia.items.filter((x) => x.i !== i); repintar(); };
  });
  $('#com-cerrar').onclick = () => { Object.assign(st, nuevoEstado()); repintar(); };
  const msg = (m) => { $('#com-msg').textContent = m; };
  const enviar = async (modo) => {
    leer(); if (st.enviando) return; st.enviando = true;
    const ya = enviadas(rows, st.clave)[0];
    const body = { caso_id: caso.id, plantilla: st.clave, destinatario: destDe(st), modo, asunto: ya && modo === 'real' ? 'Recordatorio: ' + st.asunto : st.asunto, cuerpo_html: armar(caso, st), ligada_a: ya && modo === 'real' ? ya.id : null };
    for (const id of ['#com-enviar', '#com-prueba']) $(id).disabled = true; msg('Enviando…');
    const inv = ctx.supabase.functions?.invoke;
    if (!inv) { st.enviando = false; for (const id of ['#com-enviar', '#com-prueba']) $(id).disabled = false; return msg('El envío todavía no está conectado en esta pantalla. La carta no se envió.'); }
    const { error } = await ctx.supabase.functions.invoke('enviar-comunicacion-caso', { body });
    st.enviando = false;
    if (error) { for (const id of ['#com-enviar', '#com-prueba']) $(id).disabled = false; return msg('No se pudo enviar: ' + (error.message || 'error desconocido') + '. Nada quedó enviado.'); }
    Object.assign(st, nuevoEstado()); st.aviso = modo === 'prueba' ? 'Prueba enviada a la dirección de pruebas.' : 'Carta enviada y registrada en el historial.'; alEnviar();
  };
  $('#com-prueba').onclick = () => enviar('prueba');
  $('#com-enviar').onclick = () => {
    $('#com-confirmar').innerHTML = `<div style="border:2px solid #1A2C45;border-radius:10px;padding:10px 12px"><strong>Se enviará ${destDe(st) === 'propietario' ? 'al PROPIETARIO' : 'al ARRENDATARIO'}.</strong> ¿Confirma?<div style="display:flex;gap:8px;margin-top:8px"><button type="button" class="v-btn v-primary" id="com-si" style="min-height:44px">Sí, enviar</button><button type="button" class="v-btn v-quiet" id="com-no" style="min-height:44px">Cancelar</button></div></div>`;
    $('#com-si').onclick = () => enviar('real'); $('#com-no').onclick = () => { $('#com-confirmar').innerHTML = ''; };
  };
  if (st.aviso) { msg(st.aviso); delete st.aviso; }
}
