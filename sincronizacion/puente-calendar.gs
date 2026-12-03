/**
 * PUENTE entre la plataforma y los Google Calendar de cada ciudad. Va en el MISMO proyecto de Apps Script que
 * importar-calendar-y-bot.gs («SEDI A SUPABASE»), porque usa sus funciones y la lista CALENDARIOS.
 *
 *  1) Calendar → plataforma: lo que alguien agende todavía en Calendar entra a la agenda y bloquea ese horario.
 *  2) Plataforma → Calendar: cada cita creada en la plataforma se escribe en el calendario del asesor; si se mueve,
 *     se mueve; si se cancela, se quita. Solo se tocan eventos creados por este puente (llevan la etiqueta agendaCitaId).
 *
 * Quién manda: la cita nacida en la plataforma se cambia en la plataforma; la nacida en Calendar se cambia en Calendar.
 * Si una nacida en Calendar se cancela en la plataforma, el evento NO se borra: se marca «[CANCELADA en la plataforma]».
 *
 * Uso: PRUEBA_puenteEnSeco() (no escribe nada) → puenteCalendar() una vez a mano → activarPuente() (cada 10 minutos).
 * Para detenerlo: apagarPuente(). Propiedad opcional AVISO_CORREO: a quién avisar si una cita de Calendar no pudo entrar.
 */
const ETIQUETA_CITA = 'agendaCitaId';
const MARCA_CANCELADA = '[CANCELADA en la plataforma] ';

function puenteCalendar() {
  const candado = LockService.getScriptLock();
  if (!candado.tryLock(1000)) return Logger.log('Ya hay una sincronización corriendo.');
  try {
    const r = importarCitasAAgenda();
    avisarFallos_((r && r.fallidas) || []);
    exportarAgendaACalendar_(false);
  } finally { candado.releaseLock(); }
}

function PRUEBA_puenteEnSeco() { PRUEBA_agendaEnSeco(); exportarAgendaACalendar_(true); }

function activarPuente() {
  apagarPuente();
  ScriptApp.newTrigger('puenteCalendar').timeBased().everyMinutes(10).create();
}

function apagarPuente() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'puenteCalendar').forEach(t => ScriptApp.deleteTrigger(t));
}

function todas_(cfg, consulta) {
  const filas = [];
  for (let off = 0; ; off += 1000) {
    const lote = rest_(cfg, 'get', consulta + '&order=id&limit=1000&offset=' + off);
    filas.push.apply(filas, lote);
    if (lote.length < 1000) return filas;
  }
}

const nacioEnCalendar_ = c => String(c.evento_calendar_id || '').indexOf('ics:') === 0 || /^Importada de Google Calendar/.test(c.notas || '');
const momento_ = (fecha, hora) => new Date(fecha + 'T' + String(hora).slice(0, 8) + (String(hora).length === 5 ? ':00' : '') + '-05:00');

function textoEvento_(c, inm, asesor) {
  const quien = c.cliente_nombre || 'Sin nombre';
  const que = inm ? 'Visita inmueble ' + inm.numero_inmueble : (c.titulo || 'Cita');
  return {
    titulo: que + ' · ' + quien,
    lugar: (inm && inm.direccion) || c.direccion_libre || '',
    descripcion: ['Creada en la plataforma de citas. Los cambios se hacen allá, no aquí.',
      inm ? 'Inmueble: ' + inm.numero_inmueble : '', 'Cliente: ' + quien,
      c.cliente_telefono ? 'Teléfono: ' + c.cliente_telefono : '', c.cliente_email ? 'Correo: ' + c.cliente_email : '',
      asesor ? 'Asesor: ' + asesor : ''].filter(String).join('\n'),
  };
}

function calendarioDe_(asesor, ciudad) {
  return CALENDARIOS.filter(k => k.asesor === asesor)[0] || CALENDARIOS.filter(k => k.ciudad === ciudad)[0] || null;
}

function exportarAgendaACalendar_(enSeco) {
  const cfg = propsImp_(), v = ventana_(cfg);
  const dia = d => Utilities.formatDate(d, TZ_IMP, 'yyyy-MM-dd');
  const hoy = dia(new Date()), hasta = dia(v.hasta);
  const campos = 'id,fecha,hora_inicio,hora_fin,estado,es_prueba,evento_calendar_id,notas,asesor_id,inmueble_id,titulo,direccion_libre,cliente_nombre,cliente_telefono,cliente_email';
  const citas = todas_(cfg, 'agenda_citas?select=' + campos + '&empresa_id=eq.' + cfg.empresaId + '&fecha=gte.' + hoy + '&fecha=lt.' + hasta);
  const asesores = {}; todas_(cfg, 'agenda_asesores?select=id,nombre&empresa_id=eq.' + cfg.empresaId).forEach(a => { asesores[a.id] = a.nombre; });
  const inmuebles = {}; todas_(cfg, 'agenda_inmuebles?select=id,numero_inmueble,direccion,ciudad&empresa_id=eq.' + cfg.empresaId).forEach(i => { inmuebles[i.id] = i; });

  // Lo que hay hoy en Calendar, desde el comienzo del día.
  const inicioDia = momento_(hoy, '00:00:00'), propios = {}, porId = {};
  CALENDARIOS.forEach(k => CalendarApp.getCalendarById(k.id).getEvents(inicioDia, v.hasta).forEach(ev => {
    const tag = ev.getTag(ETIQUETA_CITA);
    if (tag) (propios[tag] = propios[tag] || []).push({ ev: ev, cal: k });
    else porId[ev.getId()] = ev;
  }));

  const n = { creadas: 0, movidas: 0, quitadas: 0, marcadas: 0, sinCalendario: 0, fallos: 0 };
  const vistas = {};
  citas.forEach(c => {
    try {
      if (nacioEnCalendar_(c)) {
        const ev = porId[c.evento_calendar_id];
        if (c.estado === 'cancelada' && ev && ev.getTitle().indexOf(MARCA_CANCELADA) !== 0) { if (!enSeco) ev.setTitle(MARCA_CANCELADA + ev.getTitle()); n.marcadas++; }
        return;
      }
      vistas[c.id] = true;
      const mios = propios[c.id] || [];
      if (c.es_prueba || c.estado === 'cancelada') { mios.forEach(m => { if (!enSeco) m.ev.deleteEvent(); n.quitadas++; }); return; }
      if (c.estado !== 'confirmada') return;
      const inm = inmuebles[c.inmueble_id], asesor = asesores[c.asesor_id];
      const destino = calendarioDe_(asesor, inm && inm.ciudad);
      if (!destino) { n.sinCalendario++; return Logger.log('Sin calendario para la cita ' + c.id + ' (' + (asesor || 'sin asesor') + ')'); }
      const ini = momento_(c.fecha, c.hora_inicio), fin = momento_(c.fecha, c.hora_fin), t = textoEvento_(c, inm, asesor);
      const actual = mios.filter(m => m.cal.id === destino.id)[0];
      // Sobran: copias repetidas o en el calendario de otro asesor.
      mios.filter(m => m !== actual).forEach(m => { if (!enSeco) m.ev.deleteEvent(); n.quitadas++; });
      let evento = actual && actual.ev;
      if (!evento) {
        n.creadas++;
        if (enSeco) return;
        evento = CalendarApp.getCalendarById(destino.id).createEvent(t.titulo, ini, fin, { location: t.lugar, description: t.descripcion });
        evento.setTag(ETIQUETA_CITA, c.id);
      } else if (evento.getStartTime().getTime() !== ini.getTime() || evento.getEndTime().getTime() !== fin.getTime()) {
        n.movidas++;
        if (!enSeco) evento.setTime(ini, fin);
      }
      if (!enSeco && c.evento_calendar_id !== evento.getId()) rest_(cfg, 'patch', 'agenda_citas?id=eq.' + c.id, { evento_calendar_id: evento.getId() }, { Prefer: 'return=minimal' });
    } catch (e) { n.fallos++; Logger.log('FALLÓ al pasar a Calendar ' + c.id + ': ' + e.message); }
  });

  // Eventos propios cuya cita ya no está en estas fechas (se movió muy lejos, al pasado o se eliminó).
  Object.keys(propios).filter(id => !vistas[id]).forEach(id => {
    try {
      const r = rest_(cfg, 'get', 'agenda_citas?select=id,fecha,estado&empresa_id=eq.' + cfg.empresaId + '&id=eq.' + encodeURIComponent(id));
      if (r.length && r[0].estado === 'completada') return;
      propios[id].forEach(m => { if (!enSeco) m.ev.deleteEvent(); n.quitadas++; });
    } catch (e) { n.fallos++; Logger.log('FALLÓ al revisar ' + id + ': ' + e.message); }
  });
  Logger.log((enSeco ? '[EN SECO] ' : '') + 'Plataforma → Calendar: ' + JSON.stringify(n));
  return n;
}

/** Un solo aviso por cada grupo nuevo de citas que no pudieron entrar (casi siempre porque chocan con otra). */
function avisarFallos_(fallidas) {
  const p = PropertiesService.getScriptProperties(), para = p.getProperty('AVISO_CORREO');
  const firma = fallidas.slice().sort().join('|').slice(0, 8000);
  if (firma === (p.getProperty('FALLOS_AVISADOS') || '')) return;
  p.setProperty('FALLOS_AVISADOS', firma);
  if (para && fallidas.length) MailApp.sendEmail(para, 'Citas de Calendar que no entraron a la plataforma', 'Revisen estas citas (suelen cruzarse con otra ya agendada):\n\n' + fallidas.join('\n'));
}
