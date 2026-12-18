/**
 * SINCRONIZADOR GOOGLE CALENDAR <-> PLATAFORMA (dos sentidos, con memoria).
 * Va en el mismo proyecto de Apps Script que importar-calendar-y-bot.gs y puente-calendar.gs, y REEMPLAZA a
 * importarCitasAAgenda() y exportarAgendaACalendar_() dentro del puente (esas dos quedan en el archivo, sin usarse).
 * Requiere el SQL 144 (tabla agenda_calendar_sync). Sin esa tabla, no corre.
 *
 * QUÉ HACE
 *  - Importa TODO evento de los calendarios (visitas, inventarios, inspecciones, reuniones...), con título y descripción.
 *    El tipo sale del título (inventario, inspección, entrega, llaves, firma, foto, mantenimiento; si no, «otro»).
 *    Los eventos de todo el día y los repetitivos no se importan.
 *  - Cambio de fecha/hora, título, descripción o cancelación: se pasa al otro sistema.
 *  - Quién cambió se sabe por una «huella» del último estado en que ambos coincidían (tabla agenda_calendar_sync):
 *      solo cambió Calendar -> se aplica en la plataforma; solo cambió la plataforma -> se aplica en Calendar;
 *      cambiaron los dos -> manda la plataforma y se anota el conflicto.
 *  - Cada cambio pasado entre sistemas deja una línea en la bitácora de la plataforma (agenda_citas_historial).
 *    Google Calendar NO informa quién editó un evento; por eso esas líneas dicen «Google Calendar» y el calendario.
 *  - Cancelar en la plataforma: si la cita nació en Calendar, el evento se marca «[CANCELADA en la plataforma]» y no se
 *    borra; si nació en la plataforma, el evento se borra. Borrar un evento en Calendar cancela la cita en la plataforma.
 *  - Seguro: si en una sola vuelta saldrían más de MAX_CANCELACIONES cancelaciones por «evento ausente», no cancela
 *    ninguna y avisa (puede ser un fallo de lectura de Calendar, no borrados reales).
 *
 * Uso: PRUEBA_sincronizarEnSeco() (no escribe nada, muestra el plan) -> sincronizarCalendar() una vez a mano -> activarPuente().
 */
const MAX_CANCELACIONES = 8;
const TIPOS_POR_TITULO_ = [
  [/inventario/i, 'inventario'], [/inspecci[oó]n/i, 'inspeccion'], [/entrega/i, 'entrega_inmueble'], [/llaves?\b/i, 'llaves'],
  [/firma/i, 'firma_contrato'], [/foto/i, 'fotografia'], [/mantenimiento|reparaci[oó]n/i, 'mantenimiento'],
];
const MARCA_ORIGEN_ = 'Importada de Google Calendar';
const SIN_DESCRIPCION_ = '(sin descripción)';

// ---------- Lógica pura (se prueba en Node con tests/sincronizador-calendar.test.mjs) ----------

function tipoDeTexto_(texto) {
  for (let i = 0; i < TIPOS_POR_TITULO_.length; i++) if (TIPOS_POR_TITULO_[i][0].test(texto || '')) return TIPOS_POR_TITULO_[i][1];
  return 'otro';
}

/** La base (agenda_citas_inmueble_o_libre_check) solo deja estos tipos SIN inmueble; los demás se guardan como «otro». */
const TIPOS_SIN_INMUEBLE_ = ['captacion', 'llaves', 'firma_contrato', 'reunion_cliente', 'tramite', 'reunion_interna', 'otro'];
const tipoPermitido_ = (tipo, conInmueble) => (conInmueble || TIPOS_SIN_INMUEBLE_.indexOf(tipo) >= 0) ? tipo : 'otro';

function limpiarTexto_(t) {
  return String(t || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ').split('\n').map(l => l.trim()).filter(Boolean).join('\n').slice(0, 2000);
}

const hora8_ = h => { const s = String(h || ''); return s.length === 5 ? s + ':00' : s.slice(0, 8); };
const sinMarca_ = t => String(t || '').replace(MARCA_CANCELADA, '');

/** Las notas de una cita importada: primera línea = origen; el resto = descripción del evento. */
function descDeNotas_(notas) {
  const l = String(notas || '').split('\n');
  return limpiarTexto_(l.slice(l[0].indexOf(MARCA_ORIGEN_) === 0 ? 1 : 0).join('\n')).replace(SIN_DESCRIPCION_, '');
}
const primeraLinea_ = notas => { const l = String(notas || '').split('\n')[0]; return l.indexOf(MARCA_ORIGEN_) === 0 ? l : MARCA_ORIGEN_; };

/** Estado comparable de una cita de la plataforma. Solo las nacidas en Calendar comparan título y descripción. */
function estadoDeCita_(c, nacioCal) {
  const s = { fecha: c.fecha, hi: hora8_(c.hora_inicio), hf: hora8_(c.hora_fin), cancelada: c.estado === 'cancelada', titulo: '', desc: '', usarDesc: false };
  if (nacioCal) {
    s.titulo = c.inmueble_id ? '' : (c.titulo || '');
    s.desc = descDeNotas_(c.notas);
    s.usarDesc = String(c.notas || '').split('\n').length > 1 && s.desc !== '' || String(c.notas || '').indexOf(SIN_DESCRIPCION_) >= 0;
  }
  return s;
}

/** Estado comparable de un evento (null = no existe). p = estado de la cita, para copiar lo que no se compara. */
function estadoDeEvento_(datos, p, nacioCal, conInmueble) {
  if (!datos) return { fecha: p.fecha, hi: p.hi, hf: p.hf, cancelada: true, titulo: p.titulo, desc: p.desc, usarDesc: p.usarDesc };
  const s = { fecha: datos.fecha, hi: datos.hi, hf: datos.hf, cancelada: String(datos.titulo || '').indexOf(MARCA_CANCELADA) === 0, titulo: '', desc: '', usarDesc: p.usarDesc };
  if (nacioCal) {
    s.titulo = conInmueble ? '' : sinMarca_(datos.titulo);
    s.desc = p.usarDesc ? limpiarTexto_(datos.descripcion).replace(SIN_DESCRIPCION_, '') : '';
  }
  return s;
}

const canon_ = s => [s.fecha, s.hi, s.hf, s.cancelada ? 'X' : '-', s.titulo || '', s.desc || ''].join('␟');

function hash_(texto) {
  if (typeof Utilities !== 'undefined') return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, texto).map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
  return require('crypto').createHash('md5').update(texto).digest('hex');
}

/** Decide quién cambió. p y e son estados comparables; guardada = huella de la última vez que coincidían (o ''). */
function decidir_(p, e, guardada, nacioCal) {
  const hp = hash_(canon_(p)), hc = hash_(canon_(e));
  if (hp === hc) return { accion: 'nada', huella: hp };
  if (!guardada) return nacioCal ? { accion: 'a_plataforma', huella: hc } : { accion: 'a_calendar', huella: hp };
  if (hp === guardada) return { accion: 'a_plataforma', huella: hc };
  if (hc === guardada) return { accion: 'a_calendar', huella: hp };
  return { accion: 'conflicto', huella: hp }; // cambiaron los dos: manda la plataforma
}

/** Qué cambió entre dos estados, en palabras. */
function queCambio_(a, b) {
  const q = [];
  if (a.fecha !== b.fecha || a.hi !== b.hi || a.hf !== b.hf) q.push('horario (' + a.fecha + ' ' + a.hi.slice(0, 5) + '-' + a.hf.slice(0, 5) + ' → ' + b.fecha + ' ' + b.hi.slice(0, 5) + '-' + b.hf.slice(0, 5) + ')');
  if (a.cancelada !== b.cancelada) q.push(b.cancelada ? 'cancelación' : 'reactivación');
  if (a.titulo !== b.titulo) q.push('título («' + a.titulo + '» → «' + b.titulo + '»)');
  if (a.desc !== b.desc) q.push('descripción');
  return q.join('; ');
}

// ---------- Apps Script ----------

function datosDeEvento_(ev) {
  const ini = ev.getStartTime(), fin = ev.getEndTime();
  const hi = Utilities.formatDate(ini, TZ_IMP, 'HH:mm:ss'), hf = Utilities.formatDate(fin, TZ_IMP, 'HH:mm:ss');
  return { fecha: Utilities.formatDate(ini, TZ_IMP, 'yyyy-MM-dd'), hi: hi, hf: hf > hi ? hf : hi.slice(0, 3) + '59:00', titulo: ev.getTitle(), descripcion: ev.getDescription() };
}

function quienCreo_(ev) { try { return ev.getCreators().join(', '); } catch (e) { return ''; } }

function bitacora_(cfg, citaId, accion, motivo) {
  rest_(cfg, 'post', 'agenda_citas_historial', [{ cita_id: citaId, empresa_id: cfg.empresaId, accion: accion, motivo: String(motivo).slice(0, 900) }], { Prefer: 'return=minimal' });
}

function guardarHuellas_(cfg, filas) {
  for (let i = 0; i < filas.length; i += 200) {
    rest_(cfg, 'post', 'agenda_calendar_sync?on_conflict=cita_id', filas.slice(i, i + 200).map(f => ({ cita_id: f.cita_id, empresa_id: cfg.empresaId, huella: f.huella, actualizado_en: new Date().toISOString() })),
      { Prefer: 'resolution=merge-duplicates,return=minimal' });
  }
}

function PRUEBA_sincronizarEnSeco() { return sincronizarCalendar_(true); }
function sincronizarCalendar() {
  const candado = LockService.getScriptLock();
  if (!candado.tryLock(30000)) return Logger.log('Ya hay una sincronización corriendo.');
  try { const r = sincronizarCalendar_(false); avisarFallos_((r && r.fallidas) || []); } finally { candado.releaseLock(); }
}

function sincronizarCalendar_(enSeco) {
  const cfg = propsImp_(), v = ventana_(cfg), mapa = mapaAgenda_(cfg);
  const dia = d => Utilities.formatDate(d, TZ_IMP, 'yyyy-MM-dd');
  const hoy = dia(new Date()), hasta = dia(v.hasta), inicioHoy = momento_(hoy, '00:00:00');
  const desde = v.desde < inicioHoy ? v.desde : inicioHoy;
  const campos = 'id,fecha,hora_inicio,hora_fin,estado,es_prueba,evento_calendar_id,notas,asesor_id,inmueble_id,titulo,direccion_libre,cliente_nombre,cliente_telefono,cliente_email,tipo_cita';
  const base = 'agenda_citas?select=' + campos + '&empresa_id=eq.' + cfg.empresaId;

  // 1) Lo que hay en la plataforma: citas ligadas a un evento + las de la plataforma aún sin evento.
  const citas = {}, huellas = {};
  todas_(cfg, base + '&evento_calendar_id=not.is.null').forEach(c => { citas[c.id] = c; });
  todas_(cfg, base + '&evento_calendar_id=is.null&fecha=gte.' + hoy + '&fecha=lt.' + hasta).forEach(c => { citas[c.id] = c; });
  todas_(cfg, 'agenda_calendar_sync?select=cita_id,huella&empresa_id=eq.' + cfg.empresaId, 'cita_id').forEach(h => { huellas[h.cita_id] = h.huella; });
  const asesores = {}; todas_(cfg, 'agenda_asesores?select=id,nombre&empresa_id=eq.' + cfg.empresaId).forEach(a => { asesores[a.id] = a.nombre; });
  const inmuebles = {}; todas_(cfg, 'agenda_inmuebles?select=id,numero_inmueble,direccion,ciudad&empresa_id=eq.' + cfg.empresaId).forEach(i => { inmuebles[i.id] = i; });
  const idsUsados = {}; Object.keys(citas).forEach(k => { const e = citas[k].evento_calendar_id; if (e) idsUsados[e] = citas[k]; });

  // 2) Lo que hay en Calendar.
  const propios = {}, sueltos = [], veces = {}, omitidos = { repetitivos: 0, todoElDia: 0 };
  CALENDARIOS.forEach(k => CalendarApp.getCalendarById(k.id).getEvents(desde, v.hasta).forEach(ev => {
    if (ev.isAllDayEvent()) { omitidos.todoElDia++; return; }
    const tag = ev.getTag(ETIQUETA_CITA);
    if (tag) { (propios[tag] = propios[tag] || []).push({ ev: ev, cal: k }); return; }
    veces[ev.getId()] = (veces[ev.getId()] || 0) + 1;
    sueltos.push({ ev: ev, cal: k });
  }));
  const porId = {}; sueltos.forEach(s => { if (veces[s.ev.getId()] === 1) porId[s.ev.getId()] = s; });
  omitidos.repetitivos = sueltos.filter(s => veces[s.ev.getId()] > 1).length;

  const n = { nada: 0, aPlataforma: 0, aCalendar: 0, conflictos: 0, eventosCreados: 0, eventosQuitados: 0, importadas: 0, fallos: 0, canceladasPorAusencia: 0 };
  const plan = [], fallidas = [], huellasNuevas = [], vistos = {};
  const anotar = t => { if (plan.length < 25) plan.push(t); };
  const aCancelarPorAusencia = [];

  // 3) Cita por cita (solo hoy en adelante, dentro de la ventana).
  Object.keys(citas).forEach(id => {
    const c = citas[id];
    try {
      if (c.fecha < hoy || c.fecha >= hasta) return;
      if (String(c.evento_calendar_id || '').indexOf('ics:') === 0) return;
      const nacioCal = nacioEnCalendar_(c), inm = inmuebles[c.inmueble_id], asesor = asesores[c.asesor_id];
      let ev = null, cal = null;
      if (nacioCal) {
        const s = porId[c.evento_calendar_id];
        if (s) { ev = s.ev; cal = s.cal; vistos[c.evento_calendar_id] = true; }
        else if (veces[c.evento_calendar_id] > 1) return; // repetitivo: no se toca
        else {
          // ¿Se borró o se movió fuera de lo leído? Se confirma antes de cancelar.
          for (let i = 0; i < CALENDARIOS.length && !ev; i++) { try { ev = CalendarApp.getCalendarById(CALENDARIOS[i].id).getEventById(c.evento_calendar_id); if (ev) cal = CALENDARIOS[i]; } catch (e) { ev = null; } }
          // Google devuelve por id incluso un evento BORRADO (con su hora vieja). Si su hora cae dentro de lo que se leyó y no salió
          // en esa lectura, está borrado; solo vale como «movido a otra fecha» si ahora queda fuera del rango leído.
          if (ev && ev.getStartTime() >= desde && ev.getStartTime() < v.hasta) { ev = null; cal = null; }
        }
      } else {
        const mios = propios[c.id] || [];
        vistos[c.id] = true;
        const destino = calendarioDe_(asesor, inm && inm.ciudad);
        const actual = mios.filter(m => destino && m.cal.id === destino.id)[0];
        mios.filter(m => m !== actual).forEach(m => { if (!enSeco) m.ev.deleteEvent(); n.eventosQuitados++; });
        if (actual) { ev = actual.ev; cal = actual.cal; } else if (mios.length) { ev = mios[0].ev; cal = mios[0].cal; }
        cal = cal || destino;
        if (!ev && !huellas[c.id]) { // nunca tuvo evento: crearlo
          if (c.es_prueba || c.estado !== 'confirmada') return;
          if (!destino) return anotar('SIN CALENDARIO ' + c.id);
          n.eventosCreados++; anotar('crear evento ' + c.fecha + ' ' + String(c.hora_inicio).slice(0, 5) + ' ' + (asesor || ''));
          if (enSeco) return;
          const t = textoEvento_(c, inm, asesor);
          const nuevo = CalendarApp.getCalendarById(destino.id).createEvent(t.titulo, momento_(c.fecha, c.hora_inicio), momento_(c.fecha, c.hora_fin), { location: t.lugar, description: t.descripcion });
          nuevo.setTag(ETIQUETA_CITA, c.id);
          if (c.evento_calendar_id !== nuevo.getId()) rest_(cfg, 'patch', 'agenda_citas?id=eq.' + c.id, { evento_calendar_id: nuevo.getId() }, { Prefer: 'return=minimal' });
          huellasNuevas.push({ cita_id: c.id, huella: hash_(canon_(estadoDeCita_(c, false))) });
          return;
        }
        if (c.es_prueba) { if (ev && !enSeco) ev.deleteEvent(); if (ev) n.eventosQuitados++; return; }
      }
      if (c.estado !== 'confirmada' && c.estado !== 'cancelada') return; // completadas y otras: no se tocan
      const p = estadoDeCita_(c, nacioCal);
      const e = estadoDeEvento_(ev ? datosDeEvento_(ev) : null, p, nacioCal, !!c.inmueble_id);
      const d = decidir_(p, e, huellas[c.id] || '', nacioCal);
      if (d.accion === 'nada') { n.nada++; if (huellas[c.id] !== d.huella) huellasNuevas.push({ cita_id: c.id, huella: d.huella }); return; }

      const haciaPlataforma = d.accion === 'a_plataforma';
      const cambio = haciaPlataforma ? queCambio_(p, e) : queCambio_(e, p);
      const etiqueta = (d.accion === 'conflicto' ? 'CONFLICTO (manda la plataforma) ' : haciaPlataforma ? 'Calendar→plataforma ' : 'plataforma→Calendar ');
      if (haciaPlataforma && e.cancelada && !p.cancelada && !ev) { // ausencia confirmada: se decide al final, con tope
        aCancelarPorAusencia.push({ c: c, p: p, e: e, d: d, cal: cal || (asesor ? { asesor: asesor, asignado: true } : null), cambio: cambio }); return;
      }
      anotar(etiqueta + c.fecha + ' ' + String(c.hora_inicio).slice(0, 5) + ' · ' + cambio);
      if (d.accion === 'conflicto') n.conflictos++; else if (haciaPlataforma) n.aPlataforma++; else n.aCalendar++;
      if (enSeco) return;
      if (haciaPlataforma) aplicarAPlataforma_(cfg, c, p, e, nacioCal, cal, ev, cambio);
      else { aplicarACalendar_(ev, c, p, nacioCal, inm, asesor, cal, cfg); if (d.accion === 'conflicto') bitacora_(cfg, c.id, 'editada', 'Conflicto con Google Calendar (cambiaron los dos lados): se dejó la versión de la plataforma. Calendar tenía: ' + queCambio_(p, e)); else bitacora_(cfg, c.id, 'editada', 'Plataforma → Google Calendar' + (cal ? ' (calendario de ' + cal.asesor + ')' : '') + ': ' + cambio); }
      huellasNuevas.push({ cita_id: c.id, huella: d.huella });
    } catch (err) { n.fallos++; fallidas.push(c.fecha + ' ' + String(c.hora_inicio).slice(0, 5) + ' · ' + (c.cliente_nombre || c.titulo || '') + ' (' + err.message + ')'); Logger.log('FALLÓ ' + c.id + ': ' + err.message); }
  });

  // 4) Cancelaciones por «evento ausente», con tope de seguridad.
  if (aCancelarPorAusencia.length > MAX_CANCELACIONES) {
    Logger.log('PARO DE SEGURIDAD: ' + aCancelarPorAusencia.length + ' citas parecen borradas en Calendar (tope ' + MAX_CANCELACIONES + '). No se canceló ninguna; revisar si Calendar respondió bien.');
    fallidas.push('PARO DE SEGURIDAD: ' + aCancelarPorAusencia.length + ' citas parecen borradas en Calendar; no se canceló ninguna.');
  } else aCancelarPorAusencia.forEach(x => {
    try {
      n.canceladasPorAusencia++; anotar('Calendar→plataforma (evento borrado) ' + x.c.fecha + ' ' + String(x.c.hora_inicio).slice(0, 5));
      if (enSeco) return;
      aplicarAPlataforma_(cfg, x.c, x.p, x.e, nacioEnCalendar_(x.c), x.cal, null, 'cancelación (el evento se borró en Google Calendar)');
      huellasNuevas.push({ cita_id: x.c.id, huella: x.d.huella });
    } catch (err) { n.fallos++; fallidas.push(x.c.fecha + ' · ' + (x.c.cliente_nombre || '') + ' (' + err.message + ')'); }
  });

  // 5) Eventos de Calendar que aún no son cita: se importan (con o sin datos de cliente).
  const nuevos = [];
  sueltos.forEach(s => {
    const id = s.ev.getId();
    if (veces[id] > 1 || idsUsados[id] || idsUsados['ics:' + id]) return;
    if (s.ev.getTitle().indexOf(MARCA_CANCELADA) === 0) return;
    const pb = parsearDescripcion_(s.ev.getDescription()), dt = datosDeEvento_(s.ev), ahora = new Date(), fin = s.ev.getEndTime();
    const inmuebleId = pb.inmueble ? (mapa.inmuebles[pb.inmueble] || null) : null;
    const asesorId = mapa.asesores[pb.asesor || s.cal.asesor] || mapa.asesores[s.cal.asesor] || null;
    const desc = limpiarTexto_(s.ev.getDescription());
    nuevos.push({ cita: {
      empresa_id: cfg.empresaId, evento_calendar_id: id, inmueble_id: inmuebleId, asesor_id: asesorId,
      fecha: dt.fecha, hora_inicio: dt.hi, hora_fin: dt.hf,
      cliente_nombre: pb.nombre || 'Sin cliente', cliente_telefono: pb.telefono || '', cliente_email: pb.email || '',
      estado: fin < ahora ? 'completada' : 'confirmada',
      tipo_cita: inmuebleId ? 'visita_cliente' : tipoPermitido_(tipoDeTexto_(dt.titulo + ' ' + desc), false),
      titulo: inmuebleId ? '' : (dt.titulo || 'Cita importada'),
      direccion_libre: inmuebleId ? '' : (pb.direccion || s.ev.getLocation() || ''),
      notas: MARCA_ORIGEN_ + ' (' + s.cal.ciudad + ')' + (pb.inmueble && !inmuebleId ? ' · inmueble Nº ' + pb.inmueble + ' no encontrado' : '') + '\n' + (desc || SIN_DESCRIPCION_),
      es_prueba: false }, creador: quienCreo_(s.ev), cal: s.cal });
  });
  const pasadas = nuevos.filter(x => x.cita.fecha < hoy), futuras = nuevos.filter(x => x.cita.fecha >= hoy);
  n.importadas = nuevos.length;
  if (!enSeco) {
    for (let i = 0; i < pasadas.length; i += 50) {
      const lote = pasadas.slice(i, i + 50).map(x => x.cita);
      try { rest_(cfg, 'post', 'agenda_citas', lote, { Prefer: 'return=minimal' }); }
      catch (e) { lote.forEach(c => { try { rest_(cfg, 'post', 'agenda_citas', [c], { Prefer: 'return=minimal' }); } catch (e2) { n.fallos++; Logger.log('FALLÓ ' + c.evento_calendar_id + ' ' + c.fecha + ': ' + e2.message); } }); }
    }
    futuras.forEach(x => {
      try {
        const r = rest_(cfg, 'post', 'agenda_citas', [x.cita], { Prefer: 'return=representation' });
        const creada = r && r[0];
        if (creada) {
          bitacora_(cfg, creada.id, 'editada', 'Importada desde Google Calendar (calendario de ' + x.cal.asesor + (x.creador ? '; evento creado por ' + x.creador : '') + '). Google no informa quién la editó después.');
          huellasNuevas.push({ cita_id: creada.id, huella: hash_(canon_(estadoDeCita_(creada, true))) });
        }
      } catch (e) { n.fallos++; fallidas.push(x.cita.fecha + ' ' + x.cita.hora_inicio.slice(0, 5) + ' · ' + x.cita.cliente_nombre + ' (' + e.message + ')'); Logger.log('FALLÓ ' + x.cita.evento_calendar_id + ' ' + x.cita.fecha + ': ' + e.message); }
    });
  } else futuras.forEach(x => anotar('importar nueva ' + x.cita.fecha + ' ' + x.cita.hora_inicio.slice(0, 5) + ' [' + x.cita.tipo_cita + '] ' + (x.cita.titulo || '(visita)')));

  // 6) Eventos propios cuya cita ya no está a la vista (se movió muy lejos, se eliminó): se quitan.
  Object.keys(propios).filter(id => !vistos[id] && !citas[id]).forEach(id => {
    try { propios[id].forEach(m => { if (!enSeco) m.ev.deleteEvent(); n.eventosQuitados++; }); } catch (e) { n.fallos++; }
  });

  if (!enSeco && huellasNuevas.length) guardarHuellas_(cfg, huellasNuevas);
  Logger.log((enSeco ? '[EN SECO] ' : '') + JSON.stringify(n) + ' · omitidos: ' + JSON.stringify(omitidos));
  plan.forEach(l => Logger.log('  ' + l));
  return { fallidas: fallidas, n: n };
}

function aplicarAPlataforma_(cfg, c, p, e, nacioCal, cal, ev, cambio) {
  const parche = {};
  if (p.fecha !== e.fecha || p.hi !== e.hi || p.hf !== e.hf) { parche.fecha = e.fecha; parche.hora_inicio = e.hi; parche.hora_fin = e.hf; }
  if (nacioCal && !c.inmueble_id && p.titulo !== e.titulo) parche.titulo = e.titulo;
  if (nacioCal && e.usarDesc && p.desc !== e.desc) parche.notas = primeraLinea_(c.notas) + '\n' + (e.desc || SIN_DESCRIPCION_);
  if (e.cancelada && !p.cancelada) { parche.estado = 'cancelada'; parche.motivo_cancelacion = 'Cancelada en Google Calendar'; }
  else if (!e.cancelada && p.cancelada) { parche.estado = 'confirmada'; }
  if (!Object.keys(parche).length) return;
  rest_(cfg, 'patch', 'agenda_citas?id=eq.' + c.id, parche, { Prefer: 'return=minimal' });
  bitacora_(cfg, c.id, 'editada', 'Google Calendar → plataforma' + (cal ? (cal.asignado ? ' (asesor asignado: ' : ' (calendario de ') + cal.asesor + ')' : '') + ': ' + cambio + '. Google no informa quién lo editó' + (ev && quienCreo_(ev) ? '; el evento lo creó ' + quienCreo_(ev) : '') + '.');
}

function aplicarACalendar_(ev, c, p, nacioCal, inm, asesor, cal, cfg) {
  if (p.cancelada) {
    if (!ev) return;
    if (nacioCal) { if (ev.getTitle().indexOf(MARCA_CANCELADA) !== 0) ev.setTitle(MARCA_CANCELADA + ev.getTitle()); }
    else ev.deleteEvent();
    return;
  }
  if (!ev) { // un evento que se borró en Calendar pero la plataforma lo cambió después: se vuelve a crear
    if (!cal) return;
    const t = textoEvento_(c, inm, asesor);
    const nuevo = CalendarApp.getCalendarById(cal.id).createEvent(t.titulo, momento_(c.fecha, c.hora_inicio), momento_(c.fecha, c.hora_fin), { location: t.lugar, description: t.descripcion });
    nuevo.setTag(ETIQUETA_CITA, c.id);
    rest_(cfg, 'patch', 'agenda_citas?id=eq.' + c.id, { evento_calendar_id: nuevo.getId() }, { Prefer: 'return=minimal' });
    return;
  }
  const ini = momento_(p.fecha, p.hi), fin = momento_(p.fecha, p.hf);
  if (ev.getStartTime().getTime() !== ini.getTime() || ev.getEndTime().getTime() !== fin.getTime()) ev.setTime(ini, fin);
  if (nacioCal) {
    if (!c.inmueble_id && sinMarca_(ev.getTitle()) !== p.titulo) ev.setTitle(p.titulo);
    else if (ev.getTitle().indexOf(MARCA_CANCELADA) === 0) ev.setTitle(sinMarca_(ev.getTitle()));
    if (p.usarDesc && limpiarTexto_(ev.getDescription()).replace(SIN_DESCRIPCION_, '') !== p.desc) ev.setDescription(p.desc);
  }
}

/**
 * PRUEBA (no escribe nada): informe detallado de lo que entraría. Cuenta por ciudad, tipo y período, lista los eventos
 * que no son visitas con inmueble, los repetitivos que se omiten y los cruces de horario dentro de cada calendario.
 * En los títulos se tapan los números largos (teléfonos).
 */
function PRUEBA_detalleEnSeco() {
  const cfg = propsImp_(), v = ventana_(cfg), mapa = mapaAgenda_(cfg);
  const dia = d => Utilities.formatDate(d, TZ_IMP, 'yyyy-MM-dd');
  const hoy = dia(new Date()), inicioHoy = momento_(hoy, '00:00:00'), desde = v.desde < inicioHoy ? v.desde : inicioHoy;
  const tapar = t => String(t || '').replace(/\d{6,}/g, '#').slice(0, 70);
  const ligados = {}; todas_(cfg, 'agenda_citas?select=id,evento_calendar_id&empresa_id=eq.' + cfg.empresaId + '&evento_calendar_id=not.is.null').forEach(c => { ligados[c.evento_calendar_id] = true; });
  const lista = [], veces = {};
  CALENDARIOS.forEach(k => CalendarApp.getCalendarById(k.id).getEvents(desde, v.hasta).forEach(ev => {
    if (ev.isAllDayEvent() || ev.getTag(ETIQUETA_CITA)) return;
    veces[ev.getId()] = (veces[ev.getId()] || 0) + 1; lista.push({ ev: ev, cal: k });
  }));
  const resumen = {}, repetidos = {}, otros = [], porCal = {}; let sinInm = 0, yaEstan = 0;
  lista.forEach(s => {
    const id = s.ev.getId(), dt = datosDeEvento_(s.ev);
    if (veces[id] > 1) { const k = tapar(dt.titulo); repetidos[k] = repetidos[k] || { n: 0, primera: dt.fecha }; repetidos[k].n++; return; }
    if (ligados[id] || ligados['ics:' + id]) { yaEstan++; return; }
    const pb = parsearDescripcion_(s.ev.getDescription()), inm = pb.inmueble ? (mapa.inmuebles[pb.inmueble] || null) : null;
    const tipo = inm ? 'visita_cliente' : tipoPermitido_(tipoDeTexto_(dt.titulo + ' ' + limpiarTexto_(s.ev.getDescription())), false);
    const clave = s.cal.ciudad + ' · ' + (dt.fecha < hoy ? 'pasadas' : 'futuras') + ' · ' + tipo;
    resumen[clave] = (resumen[clave] || 0) + 1;
    if (pb.inmueble && !inm) sinInm++;
    if (!inm) otros.push(dt.fecha + ' ' + dt.hi.slice(0, 5) + ' [' + tipo + '] ' + tapar(dt.titulo));
    (porCal[s.cal.ciudad] = porCal[s.cal.ciudad] || []).push({ f: dt.fecha, hi: dt.hi, hf: dt.hf, t: tapar(dt.titulo) });
  });
  Logger.log('RESUMEN (ya importadas: ' + yaEstan + ' · con Nº de inmueble que no existe: ' + sinInm + ')');
  Object.keys(resumen).sort().forEach(k => Logger.log('  ' + k + ': ' + resumen[k]));
  Logger.log('SIN INMUEBLE (' + otros.length + '):'); otros.sort().slice(0, 40).forEach(o => Logger.log('  ' + o));
  Logger.log('REPETITIVOS QUE SE OMITEN (' + Object.keys(repetidos).length + ' distintos):');
  Object.keys(repetidos).forEach(k => Logger.log('  ' + k + ' · ' + repetidos[k].n + ' veces desde ' + repetidos[k].primera));
  let cruces = 0; const ejemplos = [];
  Object.keys(porCal).forEach(c => {
    const l = porCal[c].sort((a, b) => (a.f + a.hi).localeCompare(b.f + b.hi));
    for (let i = 1; i < l.length; i++) if (l[i].f === l[i - 1].f && l[i].hi < l[i - 1].hf) { cruces++; if (ejemplos.length < 15) ejemplos.push(c + ' ' + l[i].f + ' ' + l[i].hi.slice(0, 5) + ' «' + l[i].t + '» con «' + l[i - 1].t + '»'); }
  });
  Logger.log('CRUCES ENTRE EVENTOS DEL MISMO CALENDARIO: ' + cruces); ejemplos.forEach(x => Logger.log('  ' + x));
}

/** Fija desde qué fecha se leen citas (propiedad IMPORTAR_DESDE). Para traer todo el año: FIJAR_IMPORTAR_DESDE_ANO(). */
function FIJAR_IMPORTAR_DESDE_ANO() {
  PropertiesService.getScriptProperties().setProperty('IMPORTAR_DESDE', '2026-01-01');
  Logger.log('IMPORTAR_DESDE = ' + PropertiesService.getScriptProperties().getProperty('IMPORTAR_DESDE'));
}

/** Quita la propiedad IMPORTAR_DESDE: desde ahí solo se lee de hoy en adelante (lo normal para el puente). */
function QUITAR_IMPORTAR_DESDE() {
  PropertiesService.getScriptProperties().deleteProperty('IMPORTAR_DESDE');
  Logger.log('IMPORTAR_DESDE = ' + PropertiesService.getScriptProperties().getProperty('IMPORTAR_DESDE'));
}
