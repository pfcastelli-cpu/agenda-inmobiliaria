// Menú «Leads»: lo que ha llegado por los portales y, aparte, los anuncios que están generando errores (portales y
// WhatsApp). Datos: agenda_leads (sql/110) y acciones de sql/133 + función «responder-lead». Solo administración y coordinación.
import { resumenBusqueda } from '../../supabase/functions/_shared/busqueda.ts';
import { PORTALES, ESTADOS, POR_RESOLVER, CON_OPCIONES, sinTildes, urlSegura, telefonoWa, agruparErrores, consejoAnuncio, ANUNCIO, urlAnuncio, sugerirInmuebles, pistasDelLead, resumenPistas, ciudadDelLead, saludoLead, enlaceWhatsapp } from './leads-datos.js';
import { abrirPlantillaLead } from './leads-whatsapp.js';
import { citasPorContacto, citaDelLead, puedeInvitar, enlaceAgendar, marcasInvitacion, abrirInvitacion } from './leads-invitacion.js';

const filtros = { pestana: 'leads', dias: '30', portal: '', ciudad: '', estado: '', atencion: 'pendientes', texto: '' };
const PAGINA = 50;
const CADA_CUANTO = 12 * 3600000;               // un anuncio se vuelve a mirar solo pasado este tiempo
let ultimaRevisionSola = 0;                     // la revisión automática no se repite al repintar
const enlacesRevisados = new Map();             // enlaces de WhatsApp: no se guardan en la base
const marca = (estado) => (estado ? `<span class="ld-chip" data-anuncio="${estado}">${ANUNCIO[estado] || ''}</span>` : '');

const cuando = (iso) => new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
const pesos = (n) => (n ? '$' + Math.round(n).toLocaleString('es-CO') : '');
const resumenInm = (i) => [i.tipo_inmueble, i.tipo_oferta, [i.barrio, i.ciudad].filter(Boolean).join(', '), i.habitaciones ? `${i.habitaciones} hab.` : '',
  pesos(String(i.tipo_oferta).toLowerCase() === 'venta' ? i.valor_venta : i.valor_canon)].filter(Boolean).join(' · ');

async function traerTodo(consulta, tope = 5000) {
  const filas = [];
  for (let desde = 0; desde < tope; desde += 1000) {
    const { data, error } = await consulta().range(desde, desde + 999);
    if (error) throw error;
    filas.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  return filas;
}

/** Conversaciones de WhatsApp donde el bot no logró identificar el inmueble, con el último enlace que mandó el cliente. */
async function erroresWhatsapp(supabase, empresaId) {
  const { data: convs, error } = await supabase.from('agenda_wa_conversaciones')
    .select('id, nombre, telefono, ultimo_texto, ultimo_en').eq('empresa_id', empresaId).eq('alerta', 'inmueble_no_identificado')
    .order('ultimo_en', { ascending: false }).limit(100);
  if (error || !convs?.length) return [];
  const { data: msgs } = await supabase.from('agenda_wa_mensajes').select('conversacion_id, texto, creado_en')
    .in('conversacion_id', convs.map((c) => c.id)).eq('direccion', 'entrada').ilike('texto', '%http%').order('creado_en', { ascending: false }).limit(500);
  return convs.map((c) => {
    const m = (msgs || []).find((x) => x.conversacion_id === c.id);
    return { ...c, enlace: urlSegura(m?.texto?.match(/https?:\/\/\S+/)?.[0]) };
  });
}

/** Correo → resumen de lo que dejó buscando (sql/134). Vacío si aún no está aplicado. */
async function busquedas(supabase, empresaId) {
  try {
    const { data, error } = await supabase.from('agenda_avisos_similares').select('email, busqueda, baja_en').eq('empresa_id', empresaId).not('busqueda', 'is', null).limit(1000);
    if (error) return new Map();
    return new Map((data || []).filter((a) => a.busqueda && !a.baja_en).map((a) => [String(a.email).toLowerCase(), resumenBusqueda(a.busqueda)]));
  } catch { return new Map(); }
}

export async function renderLeads(ctx) {
  const { el, supabase, empresaId, escape, icon, refreshIcons } = ctx;
  el.innerHTML = '<p class="v-muted">Cargando leads…</p>';
  const desde = new Date(Date.now() - Number(filtros.dias) * 86400000).toISOString();
  let leads, inmuebles, wa, buscan;
  try {
    [leads, inmuebles, wa, buscan] = await Promise.all([
      traerTodo(() => supabase.from('agenda_leads').select('*').eq('empresa_id', empresaId).gte('recibido_en', desde).order('recibido_en', { ascending: false })),
      traerTodo(() => supabase.from('agenda_inmuebles').select('id, numero_inmueble, tipo_oferta, tipo_inmueble, ciudad, barrio, localidad, habitaciones, banos, parqueaderos, valor_canon, valor_venta, disponible').eq('empresa_id', empresaId).order('numero_inmueble')),
      erroresWhatsapp(supabase, empresaId),
      busquedas(supabase, empresaId),
    ]);
  } catch (e) {
    el.innerHTML = `<div class="v-empty"><h3>No se pudieron cargar los leads</h3><p>${escape(e.message || 'Revisa la conexión e inténtalo de nuevo.')}</p></div>`;
    return;
  }
  const porNumero = new Map(inmuebles.map((i) => [i.numero_inmueble, i]));
  const agendaron = await citasPorContacto(supabase, empresaId, desde);
  const gestionActiva = !leads.length || 'atendido_en' in leads[0];
  let visibles = PAGINA;
  const esCelular = window.matchMedia?.('(pointer: coarse)').matches;
  const ciudadDe = new Map(leads.map((l) => [l.id, ciudadDelLead(l, inmuebles)]));
  const ciudades = [...new Set(ciudadDe.values())].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  if (filtros.ciudad && filtros.ciudad !== '-' && !ciudades.includes(filtros.ciudad)) filtros.ciudad = '';
  const enCiudad = (l) => !filtros.ciudad || (filtros.ciudad === '-' ? !ciudadDe.get(l.id) : ciudadDe.get(l.id) === filtros.ciudad);

  const opt = (v, t, sel) => `<option value="${escape(v)}" ${sel === v ? 'selected' : ''}>${escape(t)}</option>`;
  let grupos = agruparErrores(leads);
  const puedeRevisar = leads.length > 0 && 'anuncio_estado' in leads[0];
  let revisando = false;
  const nErrores = grupos.length + wa.length;

  el.innerHTML = `<div class="ld">
    <div class="v-eyebrow">Interesados que escriben por los portales</div>
    <h1>Leads</h1>
    <div class="v-pesta" role="tablist" aria-label="Leads">
      <button type="button" role="tab" class="v-btn" data-pestana="leads">Leads (${leads.length})</button>
      <button type="button" role="tab" class="v-btn" data-pestana="errores">Enlaces con errores (${nErrores})</button>
    </div>
    <div class="ld-barra" role="search">
      <label>Periodo<select data-f="dias" class="v-input">${[['7', 'Últimos 7 días'], ['30', 'Últimos 30 días'], ['90', 'Últimos 90 días'], ['365', 'Último año']].map(([v, t]) => opt(v, t, filtros.dias)).join('')}</select></label>
      <label>Portal<select data-f="portal" class="v-input">${opt('', 'Todos', filtros.portal)}${Object.entries(PORTALES).map(([v, t]) => opt(v, t, filtros.portal)).join('')}</select></label>
      <label><span>${icon('map-pin')} Ciudad</span><select data-f="ciudad" class="v-input">${opt('', 'Todas', filtros.ciudad)}${ciudades.map((c) => opt(c, c, filtros.ciudad)).join('')}${opt('-', 'Sin ciudad', filtros.ciudad)}</select></label>
      <label data-solo="leads">Estado<select data-f="estado" class="v-input">${opt('', 'Todos', filtros.estado)}${Object.entries(ESTADOS).map(([v, t]) => opt(v, t, filtros.estado)).join('')}</select></label>
      <label data-solo="leads">Atención<select data-f="atencion" class="v-input">${opt('pendientes', 'Sin atender', filtros.atencion)}${opt('atendidos', 'Atendidos', filtros.atencion)}${opt('', 'Todos', filtros.atencion)}</select></label>
      <label class="ld-buscar" data-solo="leads">Buscar<input data-f="texto" type="search" class="v-input" value="${escape(filtros.texto)}" placeholder="Nombre, celular, correo, inmueble o código" autocomplete="off"></label>
    </div>
    ${gestionActiva ? '' : '<p class="v-note">Por ahora es solo consulta: marcar como atendido, asignar inmueble y enviar opciones se activan al aplicar la actualización de la base (sql/133).</p>'}
    <div data-resumen></div>
    <p class="v-note" data-aviso role="status"></p>
    <div data-lista></div>
    <dialog class="ld-dialogo"></dialog>
  </div>`;

  const caja = el.querySelector('.ld');
  const lista = caja.querySelector('[data-lista]');
  const dialogo = caja.querySelector('dialog');
  const aviso = (t) => { caja.querySelector('[data-aviso]').textContent = t; };

  const filtrados = () => {
    const q = sinTildes(filtros.texto).trim();
    return leads.filter((l) => (!filtros.portal || l.portal === filtros.portal) && enCiudad(l)
      && (!filtros.estado || l.estado === filtros.estado)
      && (!filtros.atencion || (filtros.atencion === 'atendidos') === Boolean(l.atendido_en))
      && (!q || sinTildes(`${l.nombre} ${l.telefono} ${l.email} ${l.numero_inmueble || ''} ${l.codigo_portal || ''}`).includes(q)));
  };

  const tarjeta = (l) => {
    const inm = porNumero.get(l.numero_inmueble);
    const wa57 = telefonoWa(l.telefono);
    const url = urlSegura(l.url_portal) || urlAnuncio(l.portal, l.codigo_portal);
    return `<article class="ld-tarjeta" data-id="${l.id}">
      <header><strong>${escape(l.nombre || 'Sin nombre')}</strong><span class="ld-chip" data-estado="${escape(l.estado)}">${escape(ESTADOS[l.estado] || l.estado)}</span>${CON_OPCIONES.includes(l.estado) ? marca(l.anuncio_estado) : ''}
        ${ciudadDe.get(l.id) ? `<span class="ld-ciudad">${icon('map-pin')} ${escape(ciudadDe.get(l.id))}</span>` : ''}
        <span class="v-muted">${escape(PORTALES[l.portal] || l.portal)} · ${escape(cuando(l.recibido_en))}</span></header>
      <p>${l.numero_inmueble ? `<strong>Inmueble ${l.numero_inmueble}</strong>${inm ? ` · ${escape(resumenInm(inm))}` : ''}` : `<span class="v-muted">Código del portal: ${escape(l.codigo_portal || 'no viene')}</span>`}</p>
      <p class="v-muted">${escape([l.telefono, l.email].filter(Boolean).join(' · ') || 'Sin datos de contacto')}</p>
      ${l.mensaje ? `<details><summary>Mensaje</summary><p>${escape(l.mensaje)}</p></details>` : ''}
      ${l.motivo && l.estado !== 'nuevo' ? `<p class="ld-motivo">${escape(l.motivo)}</p>` : ''}
      ${marcasInvitacion(l, citaDelLead(agendaron, l), escape)}
      ${l.opciones_enviadas_en ? `<p class="v-muted">Se le enviaron opciones (${escape((l.opciones_inmuebles || []).join(', '))}) el ${escape(cuando(l.opciones_enviadas_en))}.</p>` : ''}
      ${buscan.get(String(l.email || '').trim().toLowerCase()) ? `<p class="ld-motivo"><strong>Dejó su búsqueda y autorizó avisos:</strong> ${escape(buscan.get(String(l.email).trim().toLowerCase()))}</p>` : ''}
      <div class="ld-acciones">
        ${wa57 ? `<a class="v-btn" target="_blank" rel="noopener" href="${escape(enlaceWhatsapp(l.telefono, saludoLead(l, enlaceAgendar(window.location.origin, inm)), esCelular))}">${icon('message-circle')}${esCelular ? 'WhatsApp' : 'WhatsApp Web'}</a>` : ''}
        ${wa57 ? `<button type="button" class="v-btn" data-plantilla>${icon('send')}Escribir desde el sistema</button>` : ''}
        ${l.telefono ? `<a class="v-btn" href="tel:${escape(String(l.telefono).replace(/[^\d+]/g, ''))}">${icon('phone')}Llamar</a>` : ''}
        ${l.email ? `<a class="v-btn" href="mailto:${encodeURIComponent(l.email).replace('%40', '@')}">${icon('mail')}Correo</a>` : ''}
        ${gestionActiva && puedeInvitar(l, inm) ? `<button type="button" class="v-btn v-primary" data-invitar>${icon('send')}Enviar correo para agendar</button>` : ''}
        ${url ? `<a class="v-btn" target="_blank" rel="noopener noreferrer" href="${escape(url)}">${icon('external-link')}Ver anuncio</a>` : ''}
        ${gestionActiva ? `<button type="button" class="v-btn" data-atender>${l.atendido_en ? 'Volver a pendiente' : 'Marcar atendido'}</button>` : ''}
        ${gestionActiva && POR_RESOLVER.includes(l.estado) ? '<button type="button" class="v-btn" data-asignar>Asignar inmueble</button>' : ''}
        ${gestionActiva && CON_OPCIONES.includes(l.estado) && l.email && !l.opciones_enviadas_en ? '<button type="button" class="v-btn v-primary" data-opciones>Ya no está disponible: enviar opciones</button>' : ''}
      </div>
    </article>`;
  };

  const pintarLeads = () => {
    const datos = filtrados();
    const deLaCiudad = leads.filter(enCiudad);
    const porPortal = new Map();
    for (const l of deLaCiudad) porPortal.set(l.portal, (porPortal.get(l.portal) || 0) + 1);
    const top = new Map();
    for (const l of deLaCiudad) if (l.numero_inmueble) top.set(l.numero_inmueble, (top.get(l.numero_inmueble) || new Set()).add(l.email_norm || l.telefono_norm || l.id));
    const mas = [...top].sort((a, b) => b[1].size - a[1].size).slice(0, 5);
    caja.querySelector('[data-resumen]').innerHTML = `<div class="ld-resumen">
      <div><b>${deLaCiudad.filter((l) => !l.atendido_en && l.estado !== 'duplicado').length}</b><span>Sin atender</span></div>
      ${[...porPortal].sort((a, b) => b[1] - a[1]).map(([p, n]) => `<div><b>${n}</b><span>${escape(PORTALES[p] || p)}</span></div>`).join('')}
    </div>${mas.length ? `<p class="v-muted">Más pedidos: ${mas.map(([n, s]) => `<button type="button" class="v-link" data-ver="${n}">inmueble ${n} (${s.size})</button>`).join(' · ')}</p>` : ''}`;
    lista.innerHTML = datos.length
      ? `<p class="v-muted">${datos.length} leads</p>${datos.slice(0, visibles).map(tarjeta).join('')}${datos.length > visibles ? '<button type="button" class="v-btn" data-mas>Ver más</button>' : ''}`
      : '<div class="v-empty"><h3>Nada por aquí</h3><p>No hay leads con esos filtros.</p></div>';
  };

  const pintarErrores = () => {
    caja.querySelector('[data-resumen]').innerHTML = '';
    const g = grupos.filter((x) => (!filtros.portal || x.portal === filtros.portal) && x.leads.some(enCiudad));
    const filasWa = filtros.portal && filtros.portal !== 'whatsapp' ? [] : wa;
    lista.innerHTML = `<p class="v-muted">Cada renglón es un anuncio que hay que corregir o despublicar. Los clientes que escriben por ahí no se pueden atender solos.</p>
      <div class="ld-acciones">${puedeRevisar && (g.length || filasWa.some((c) => c.enlace)) ? `<button type="button" class="v-btn v-primary" data-revisar ${revisando ? 'disabled' : ''}>${revisando ? 'Revisando anuncios…' : 'Revisar si siguen publicados'}</button>` : ''}
      ${g.length ? '<button type="button" class="v-btn" data-copiar>Copiar la lista</button>' : ''}</div>
      ${g.map((x) => `<article class="ld-tarjeta" data-grupo="${escape(x.clave)}">
        <header><strong>${escape(PORTALES[x.portal] || x.portal)} · ${escape(x.codigo || 'sin código')}</strong><span class="ld-chip" data-estado="${escape(x.estado)}">${escape(ESTADOS[x.estado] || x.estado)}</span>${marca(x.anuncio)}</header>
        <p>${x.total} ${x.total === 1 ? 'mensaje' : 'mensajes'} de ${x.personas} ${x.personas === 1 ? 'persona' : 'personas'} · último ${escape(cuando(x.ultimo))} · ${x.sinResponder} sin responder</p>
        <p class="ld-motivo">${escape(x.motivo)}</p>
        <p class="v-muted">${escape(consejoAnuncio(x.estado, x.anuncio))}${x.revisado ? ` Revisado ${escape(cuando(x.revisado))}.` : ''}</p>
        <div class="ld-acciones">
          ${x.url ? `<a class="v-btn" target="_blank" rel="noopener noreferrer" href="${escape(x.url)}">${icon('external-link')}Ver anuncio</a>` : ''}
          <button type="button" class="v-btn" data-ver="${escape(x.codigo || x.numero || '')}">Ver las personas</button>
        </div>
      </article>`).join('')}
      <h2>WhatsApp: el bot no encontró el inmueble</h2>
      ${filasWa.length ? filasWa.map((c) => `<article class="ld-tarjeta">
        <header><strong>${escape(c.nombre || c.telefono)}</strong>${marca(enlacesRevisados.get(c.enlace))}<span class="v-muted">${c.ultimo_en ? escape(cuando(c.ultimo_en)) : ''}</span></header>
        <p class="v-muted">${escape(String(c.ultimo_texto || '').slice(0, 200))}</p>
        <div class="ld-acciones">${c.enlace ? `<a class="v-btn" target="_blank" rel="noopener noreferrer" href="${escape(c.enlace)}">${icon('external-link')}Enlace que envió</a>` : ''}
          ${telefonoWa(c.telefono) ? `<a class="v-btn" target="_blank" rel="noopener" href="https://wa.me/${telefonoWa(c.telefono)}">${icon('message-circle')}Escribirle</a>` : ''}</div>
      </article>`).join('') : '<p class="v-muted">Sin casos por ahora.</p>'}`;
  };

  // Entra a los anuncios (función «verificar-anuncios») y anota cuáles siguen publicados.
  const revisar = async (forzar) => {
    if (revisando) return;
    revisando = true; aviso(''); pintar();
    const enlaces = wa.map((c) => c.enlace).filter(Boolean);
    const { data, error } = await supabase.functions.invoke('verificar-anuncios', { body: { empresa_id: empresaId, forzar, enlaces } });
    revisando = false;
    if (!caja.isConnected) return;
    if (error || !data?.ok) { pintar(); aviso('No se pudieron revisar los anuncios. Ábrelos con «Ver anuncio».'); return; }
    for (const a of data.anuncios) {
      for (const l of leads) {
        if (a.codigo ? l.portal === a.portal && l.codigo_portal === a.codigo : l.id === a.lead_id) Object.assign(l, { anuncio_estado: a.estado, anuncio_revisado_en: a.revisado_en });
      }
    }
    for (const e of data.enlaces) enlacesRevisados.set(e.url, e.estado);
    grupos = agruparErrores(leads);
    pintar();
    const retirados = data.anuncios.filter((a) => a.estado === 'retirado').length;
    const publicados = data.anuncios.filter((a) => a.estado === 'publicado').length;
    if (forzar || data.anuncios.length) aviso(`Revisados ${data.anuncios.length} anuncios: ${publicados} siguen publicados y ${retirados} ya no.${data.pendientes ? ` Faltan ${data.pendientes}: vuelve a pulsar.` : ''}`);
  };

  const pintar = () => {
    caja.querySelectorAll('[data-pestana]').forEach((b) => { const a = b.dataset.pestana === filtros.pestana; b.classList.toggle('v-primary', a); b.setAttribute('aria-selected', String(a)); });
    caja.querySelectorAll('[data-solo="leads"]').forEach((x) => { x.hidden = filtros.pestana !== 'leads'; });
    if (filtros.pestana === 'leads') pintarLeads(); else pintarErrores();
    refreshIcons();
    const vencidos = grupos.some((g) => (g.portal !== 'ciencuadras' || g.url) && (!g.revisado || Date.now() - Date.parse(g.revisado) > CADA_CUANTO));
    if (filtros.pestana === 'errores' && puedeRevisar && vencidos && Date.now() - ultimaRevisionSola > 600000) { ultimaRevisionSola = Date.now(); revisar(false); }
  };

  const cerrar = () => dialogo.close();

  const abrirAsignar = (l) => {
    const iguales = leads.filter((x) => x.id !== l.id && l.codigo_portal && x.portal === l.portal && x.codigo_portal === l.codigo_portal && POR_RESOLVER.includes(x.estado)).length;
    dialogo.innerHTML = `<form method="dialog"><h2>Asignar inmueble</h2>
      <p class="v-muted">Úsalo solo si sabes con seguridad cuál es. No envía ningún correo.</p>
      <label>Número de inmueble<input name="numero" class="v-input" inputmode="numeric" list="ld-inm" required autocomplete="off"></label>
      <datalist id="ld-inm">${inmuebles.map((i) => `<option value="${i.numero_inmueble}">${escape(resumenInm(i))}</option>`).join('')}</datalist>
      <p data-ficha class="v-muted"></p>
      ${iguales ? `<label class="ld-check"><input type="checkbox" name="todos" checked> Asignarlo también a los otros ${iguales} mensajes del mismo anuncio</label>` : ''}
      <p class="ld-motivo" data-error role="alert"></p>
      <div class="ld-acciones"><button type="button" class="v-btn" data-cerrar>Cancelar</button><button type="submit" class="v-btn v-primary">Asignar</button></div></form>`;
    const form = dialogo.querySelector('form');
    form.numero.oninput = () => { const i = porNumero.get(Number(form.numero.value)); form.querySelector('[data-ficha]').textContent = i ? `${resumenInm(i)}${i.disponible ? '' : ' · NO disponible'}` : ''; };
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const boton = form.querySelector('[type=submit]'); boton.disabled = true;
      const { data, error } = await supabase.rpc('agenda_lead_asignar_inmueble', { p_id: l.id, p_numero: Number(form.numero.value), p_mismo_codigo: Boolean(form.todos?.checked) });
      if (error) { form.querySelector('[data-error]').textContent = error.message; boton.disabled = false; return; }
      cerrar(); await renderLeads(ctx); el.querySelector('[data-aviso]').textContent = `Inmueble asignado a ${data} ${data === 1 ? 'mensaje' : 'mensajes'}.`;
    };
    dialogo.showModal();
  };

  const abrirOpciones = (l) => {
    const pistas = pistasDelLead(l, inmuebles);
    const sugeridos = sugerirInmuebles(l, inmuebles);
    const elegidos = new Set();
    dialogo.innerHTML = `<form method="dialog"><h2>Enviar opciones a ${escape(l.nombre || 'esta persona')}</h2>
      <p class="v-muted">Elige de 1 a 4 inmuebles disponibles. ${pistas.operacion || pistas.ciudad ? `Sugeridos según su interés: ${escape(resumenPistas(pistas))}.` : 'No sabemos qué buscaba: filtra por zona, tipo o número.'}</p>
      <label>Buscar entre los disponibles<input name="q" type="search" class="v-input" placeholder="Barrio, ciudad, tipo o número" autocomplete="off"></label>
      <div data-opciones-lista class="ld-opciones"></div>
      <p class="ld-motivo" data-error role="alert"></p>
      <div data-previa></div>
      <div class="ld-acciones"><button type="button" class="v-btn" data-cerrar>Cancelar</button><button type="button" class="v-btn" data-ver-correo>Ver el correo</button><button type="button" class="v-btn v-primary" data-enviar disabled>Enviar</button></div></form>`;
    const form = dialogo.querySelector('form');
    const error = form.querySelector('[data-error]');
    const previa = form.querySelector('[data-previa]');
    const enviar = form.querySelector('[data-enviar]');
    const pintarOpciones = () => {
      const q = sinTildes(form.q.value).trim();
      const base = q ? inmuebles.filter((i) => i.disponible && sinTildes(`${i.numero_inmueble} ${resumenInm(i)}`).includes(q)).slice(0, 20) : sugeridos;
      const ver = [...inmuebles.filter((i) => elegidos.has(i.numero_inmueble) && !base.includes(i)), ...base];
      form.querySelector('[data-opciones-lista]').innerHTML = ver.map((i) => `<label class="ld-check"><input type="checkbox" value="${i.numero_inmueble}" ${elegidos.has(i.numero_inmueble) ? 'checked' : ''}> <span><strong>${i.numero_inmueble}</strong> · ${escape(resumenInm(i))}</span></label>`).join('') || '<p class="v-muted">Sin resultados.</p>';
    };
    const llamar = async (mandar) => {
      error.textContent = '';
      if (!elegidos.size) { error.textContent = 'Elige al menos un inmueble.'; return null; }
      const { data, error: e } = await supabase.functions.invoke('responder-lead', { body: { lead_id: l.id, numeros: [...elegidos], enviar: mandar } });
      if (e || !data?.ok) {
        let m = data?.error;
        try { m = m || (await e.context.json()).error; } catch { /* sin detalle */ }
        error.textContent = m || 'La función de envío aún no está disponible.';
        return null;
      }
      return data;
    };
    form.q.oninput = pintarOpciones;
    form.querySelector('[data-opciones-lista]').onchange = (ev) => {
      const n = Number(ev.target.value);
      if (ev.target.checked && elegidos.size >= 4) { ev.target.checked = false; error.textContent = 'Máximo 4 opciones.'; return; }
      if (ev.target.checked) elegidos.add(n); else elegidos.delete(n);
      previa.innerHTML = ''; enviar.disabled = true; error.textContent = '';   // si cambia la selección hay que volver a ver el correo
    };
    form.querySelector('[data-ver-correo]').onclick = async () => {
      const d = await llamar(false);
      if (!d) return;
      previa.innerHTML = `<p class="v-muted">Asunto: ${escape(d.asunto)}<br>Llegará a: ${escape(d.destinatario)}${d.modo_pruebas ? ' (modo de pruebas)' : ''}</p><iframe sandbox title="Vista previa del correo"></iframe>`;
      previa.querySelector('iframe').srcdoc = d.html;
      enviar.disabled = false;
    };
    enviar.onclick = async () => {
      enviar.disabled = true;
      const d = await llamar(true);
      if (!d) { enviar.disabled = false; return; }
      cerrar(); await renderLeads(ctx); el.querySelector('[data-aviso]').textContent = `Correo enviado a ${d.destinatario}${d.modo_pruebas ? ' (modo de pruebas)' : ''}.`;
    };
    pintarOpciones();
    dialogo.showModal();
  };

  caja.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.pestana) { filtros.pestana = b.dataset.pestana; pintar(); return; }
    if (b.hasAttribute('data-cerrar')) { cerrar(); return; }
    if (b.hasAttribute('data-mas')) { visibles += PAGINA; pintar(); return; }
    if (b.dataset.ver !== undefined) {
      Object.assign(filtros, { pestana: 'leads', texto: b.dataset.ver, estado: '', atencion: '' });
      caja.querySelector('[data-f=texto]').value = filtros.texto; caja.querySelector('[data-f=estado]').value = ''; caja.querySelector('[data-f=atencion]').value = '';
      pintar(); return;
    }
    if (b.hasAttribute('data-revisar')) { await revisar(true); return; }
    if (b.hasAttribute('data-copiar')) {
      const texto = grupos.map((x) => `${PORTALES[x.portal] || x.portal} | ${x.codigo || 'sin código'} | ${x.total} mensajes | ${ANUNCIO[x.anuncio] || 'sin revisar'} | ${x.motivo} | ${x.url}`).join('\n');
      try { await navigator.clipboard.writeText(texto); aviso('Lista copiada.'); } catch { aviso('El navegador no dejó copiar.'); }
      return;
    }
    const l = leads.find((x) => x.id === b.closest('[data-id]')?.dataset.id);
    if (!l) return;
    if (b.hasAttribute('data-atender')) {
      b.disabled = true;
      const { error } = await supabase.rpc('agenda_lead_atender', { p_id: l.id, p_atendido: !l.atendido_en });
      if (error) { aviso(error.message); b.disabled = false; return; }
      l.atendido_en = l.atendido_en ? null : new Date().toISOString(); pintar();
    } else if (b.hasAttribute('data-plantilla')) await abrirPlantillaLead({ dialogo, supabase, empresaId, escape, lead: l, aviso });
    else if (b.hasAttribute('data-invitar')) await abrirInvitacion({ dialogo, supabase, escape, lead: l, aviso, alEnviar: pintar });
    else if (b.hasAttribute('data-asignar')) abrirAsignar(l);
    else if (b.hasAttribute('data-opciones')) abrirOpciones(l);
  });

  caja.querySelector('.ld-barra').addEventListener('input', async (ev) => {
    const k = ev.target.dataset.f;
    if (!k) return;
    filtros[k] = ev.target.value; visibles = PAGINA;
    if (k === 'dias') await renderLeads(ctx); else pintar();
  });

  pintar();
}
