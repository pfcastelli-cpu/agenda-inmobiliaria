/**
 * Importa a Supabase (1) las citas de los Google Calendar de cada ciudad y (2) los «intereses» del bot de WhatsApp.
 * Sirve para los informes a propietarios y para seguir funcionando MIENTRAS aún se usa Calendar (corre cada hora y solo
 * trae lo nuevo). No envía correos a nadie: escribe en tablas aparte (SQL 049, aplicado 2026-11-05).
 *
 * PRIVACIDAD: no se guarda nombre, correo ni teléfono del cliente ni el WhatsApp del bot; solo una huella anónima
 * (SHA-256 con la empresa como sal) que sirve para contar personas distintas.
 *
 * Instalado en Apps Script, proyecto «SEDI A SUPABASE». Propiedades del script:
 *   SUPABASE_URL, SUPABASE_SERVICE_KEY, EMPRESA_ID (nunca en el repo)
 *   HOJA_BOT_ID     = id de la hoja del bot de WhatsApp (pestaña INTERESES)
 *   IMPORTAR_DESDE  = fecha desde la que se leen citas, formato 2026-11-05 (si falta: hoy → solo lo NUEVO).
 *                     Historial 2026-01-01 → 2026-11-05 ya importado; para reimportarlo, poner 2026-01-01 y correr a mano.
 *
 * Uso: PRUEBA_citasEnSeco() muestra lo que leería sin guardar; PRUEBA_ejemplos() muestra 2 citas reales por ciudad
 * (con datos del cliente, SOLO en el registro de ejecución); crearActivadores() la deja corriendo cada hora.
 * Nota: en Apps Script hay además dos funciones de diagnóstico (PRUEBA_titulos, PRUEBA_crudo) que no son necesarias.
 */
const TZ_IMP = 'America/Bogota';
const DIAS_FUTURO = 90;
const CALENDARIOS = [
  { ciudad: 'Bogotá', asesor: 'Luis Jiménez', id: 'c_7f1ee8e64993854549a99d6c4c66d4c84740e67fa26a26ef6215e0448156d65c@group.calendar.google.com' },
  { ciudad: 'Medellín', asesor: 'Luisa Restrepo', id: 'c_c96cfc794357aed1b19e5372ca3d0c422e8f3579b4fd563d6322561fea13630f@group.calendar.google.com' },
  { ciudad: 'Barranquilla', asesor: 'Laura Salcedo', id: 'c_d87f1b28b4332b599ff78b73bd64cd6e192f40bac16881ee1f709e163cdaac75@group.calendar.google.com' },
];

function propsImp_() {
  const p = PropertiesService.getScriptProperties();
  const cfg = {
    url: p.getProperty('SUPABASE_URL'), key: p.getProperty('SUPABASE_SERVICE_KEY'), empresaId: p.getProperty('EMPRESA_ID'),
    hojaBot: p.getProperty('HOJA_BOT_ID'), desde: p.getProperty('IMPORTAR_DESDE'),
  };
  if (!cfg.url || !cfg.key || !cfg.empresaId) throw new Error('Faltan SUPABASE_URL, SUPABASE_SERVICE_KEY o EMPRESA_ID en las propiedades del script.');
  return cfg;
}

/** Lee la descripción del evento (formato de la reserva: 📍 Dirección, 👤 Asesor, Booked by…, Código inmueble). */
function parsearDescripcion_(desc) {
  const out = { nombre: '', email: '', telefono: '', inmueble: null, direccion: '', asesor: '' };
  if (!desc) return out;
  const texto = String(desc).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\r/g, '');
  const lineas = texto.split('\n').map(s => s.trim()).filter(Boolean);
  const i = lineas.findIndex(l => /^booked by$/i.test(l));
  if (i >= 0) {
    out.nombre = lineas[i + 1] || '';
    out.email = String(lineas[i + 2] || '').toLowerCase();
    out.telefono = String(lineas[i + 3] || '').replace(/[^\d+]/g, '');
  }
  // Etiqueta nueva «Código inmueble» o antigua «Número de Inmueble (máx. 5 dígitos…)»; el valor puede ir en la misma línea
  // o en la siguiente («633», «n633», «N° 633»).
  const j = lineas.findIndex(l => /^(c(ó|o)digo|n(ú|u)mero\s+de)\s+inmueble/i.test(l));
  if (j >= 0) {
    const resto = lineas[j].replace(/^(c(ó|o)digo|n(ú|u)mero\s+de)\s+inmueble(\s*\([^)]*\))?\s*:?/i, '');
    const cand = [resto, lineas[j + 1] || ''].map(s => (String(s).match(/(?:^|[^\d])(\d{1,5})(?!\d)/) || [])[1]).find(Boolean);
    if (cand) out.inmueble = Number(cand);
  }
  const d = texto.match(/Direcci(?:ó|o)n:\s*([^\n]+)/i); if (d) out.direccion = d[1].trim();
  const a = texto.match(/Asesor:\s*([^\n📞]+)/i); if (a) out.asesor = a[1].trim();
  return out;
}

function huella_(valor, sal) {
  const v = String(valor || '').toLowerCase().replace(/\s+/g, '');
  if (!v) return '';
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sal + '|' + v).map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('').slice(0, 24);
}

function eventosAFilas_(cal, desde, hasta, empresaId) {
  const evs = CalendarApp.getCalendarById(cal.id).getEvents(desde, hasta);
  const filas = [];
  evs.forEach(ev => {
    const pb = parsearDescripcion_(ev.getDescription());
    if (!pb.email && !pb.telefono && !pb.inmueble) return; // no es una cita de reservas (p. ej. «Vacaciones»): se ignora
    filas.push({
      empresa_id: empresaId, evento_id: ev.getId(), ciudad: cal.ciudad, calendario_asesor: cal.asesor,
      numero_inmueble: pb.inmueble, asesor_nombre: pb.asesor || cal.asesor, cliente_huella: huella_(pb.email || pb.telefono, empresaId),
      direccion: pb.direccion || ev.getLocation() || '', titulo: ev.getTitle() || '',
      inicio: ev.getStartTime().toISOString(), fin: ev.getEndTime().toISOString(), estado: 'activa',
      actualizado_en: new Date().toISOString(),
    });
  });
  return filas;
}

function ventana_(cfg) {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const desde = cfg.desde ? new Date(cfg.desde + 'T00:00:00-05:00') : hoy;
  return { desde: desde, hasta: new Date(hoy.getTime() + DIAS_FUTURO * 86400000) };
}

function rest_(cfg, metodo, ruta, cuerpo, extra) {
  const r = UrlFetchApp.fetch(cfg.url + '/rest/v1/' + ruta, {
    method: metodo, contentType: 'application/json', muteHttpExceptions: true,
    headers: Object.assign({ apikey: cfg.key, Authorization: 'Bearer ' + cfg.key }, extra || {}),
    payload: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  if (r.getResponseCode() >= 300) throw new Error('Supabase ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
  return r.getContentText() ? JSON.parse(r.getContentText()) : null;
}

/** PRUEBA: no guarda nada. Cuántas citas leería por ciudad y las primeras (con huella, sin datos personales). */
function PRUEBA_citasEnSeco() {
  const cfg = propsImp_(); const v = ventana_(cfg);
  CALENDARIOS.forEach(cal => {
    const filas = eventosAFilas_(cal, v.desde, v.hasta, cfg.empresaId);
    const sinCodigo = filas.filter(f => !f.numero_inmueble).length;
    Logger.log(cal.ciudad + ': ' + filas.length + ' citas (' + sinCodigo + ' sin código de inmueble) desde ' + v.desde.toISOString());
    filas.slice(0, 3).forEach(f => Logger.log(JSON.stringify({ inm: f.numero_inmueble, huella: f.cliente_huella.slice(0, 6), ini: f.inicio, dir: f.direccion })));
  });
}

/** Solo para revisar a ojo: 2 ejemplos reales por ciudad en el registro (no guarda nada). */
function PRUEBA_ejemplos() {
  const cfg = propsImp_(); const v = ventana_(cfg);
  CALENDARIOS.forEach(cal => {
    const evs = CalendarApp.getCalendarById(cal.id).getEvents(v.desde, v.hasta);
    let n = 0;
    for (const ev of evs) {
      const pb = parsearDescripcion_(ev.getDescription());
      if (!pb.inmueble || !pb.email) continue;
      Logger.log('[' + cal.ciudad + '] ' + Utilities.formatDate(ev.getStartTime(), TZ_IMP, 'yyyy-MM-dd HH:mm') + ' | cliente: ' + pb.nombre + ' | ' + pb.email + ' | ' + pb.telefono + ' | inmueble: ' + pb.inmueble + ' | asesor: ' + (pb.asesor || cal.asesor) + ' | dir: ' + (pb.direccion || ev.getLocation()));
      if (++n >= 2) break;
    }
  });
}

/** Importa/actualiza las citas de la ventana y marca «eliminada» las que ya no están en Calendar (solo dentro de la ventana). */
function importarCitasCalendar() {
  const cfg = propsImp_(); const v = ventana_(cfg);
  CALENDARIOS.forEach(cal => {
    const filas = eventosAFilas_(cal, v.desde, v.hasta, cfg.empresaId);
    for (let i = 0; i < filas.length; i += 200) {
      rest_(cfg, 'post', 'agenda_citas_calendar?on_conflict=empresa_id,evento_id', filas.slice(i, i + 200), { Prefer: 'resolution=merge-duplicates,return=minimal' });
    }
    const vistas = new Set(filas.map(f => f.evento_id));
    const guardadas = rest_(cfg, 'get', 'agenda_citas_calendar?select=evento_id&estado=eq.activa&empresa_id=eq.' + cfg.empresaId +
      '&ciudad=eq.' + encodeURIComponent(cal.ciudad) + '&inicio=gte.' + v.desde.toISOString() + '&inicio=lte.' + v.hasta.toISOString() + '&limit=5000');
    (guardadas || []).filter(g => !vistas.has(g.evento_id)).forEach(g => {
      rest_(cfg, 'patch', 'agenda_citas_calendar?empresa_id=eq.' + cfg.empresaId + '&evento_id=eq.' + encodeURIComponent(g.evento_id),
        { estado: 'eliminada', actualizado_en: new Date().toISOString() }, { Prefer: 'return=minimal' });
    });
    Logger.log(cal.ciudad + ': ' + filas.length + ' citas sincronizadas.');
  });
}

/** Importa la hoja INTERESES del bot (solo filas nuevas desde la última corrida). */
// El código de un portal no es un número interno. Se conserva en la clave
// para poder conciliarlo sin atribuir el interés a otro inmueble.
function prepararInteres_(r, empresaId, numeros, fila) {
  const fecha = r[0] instanceof Date ? r[0] : parsearFechaBot_(String(r[0]));
  if (!fecha || !Number.isFinite(fecha.getTime())) throw new Error('Fecha inválida');
  const contacto = String(r[2]).replace(/\D/g, '');
  if (!contacto) throw new Error('Contacto inválido');
  const huella = huella_(contacto, empresaId);
  const codigo = String(r[5] == null ? '' : r[5]).trim();
  const vacio = /^(?:n\/?a|no aplica|no especificado)?$/i.test(codigo);
  const numero = /^\d+$/.test(codigo) && Number(codigo) <= 2147483647 && numeros.has(Number(codigo)) ? Number(codigo) : null;
  const portal = /^\d{1,6}-M\d{4,10}$/i.test(codigo);
  const clave = vacio ? '' : /^\d+$/.test(codigo) ? codigo : portal ? codigo.toUpperCase() : 'revision-' + huella_(codigo, empresaId);
  if (!vacio && numero === null) Logger.log('INTERESES fila ' + fila + ': revisar código, guardado sin asignar.');
  return {
    empresa_id: empresaId, clave: fecha.toISOString() + '|' + huella + '|' + clave, fecha: fecha.toISOString(),
    ciudad: String(r[1] || ''), contacto_huella: huella, interes: String(r[3] || '').toLowerCase(), tipo_inmueble: String(r[4] || ''),
    numero_inmueble: numero, direccion: String(r[6] || ''), agendo_cita: /^s/i.test(String(r[7] || '')),
  };
}

function importarInteresesBot() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('Sincronización en curso. Se reintentará en la siguiente ejecución.');
  try { return procesarIntereses_(false); } finally { lock.releaseLock(); }
}

function PRUEBA_interesesEnSeco() { return procesarIntereses_(true); }

function procesarIntereses_(enSeco) {
  const cfg = propsImp_(), p = PropertiesService.getScriptProperties();
  if (!cfg.hojaBot) throw new Error('Falta HOJA_BOT_ID.');
  const hoja = SpreadsheetApp.openById(cfg.hojaBot).getSheetByName('INTERESES');
  const ultima = hoja.getLastRow(), previa = Number(p.getProperty('INTERESES_ULTIMA_FILA') || 1);
  if (ultima <= previa) return Logger.log('Sin intereses nuevos.');
  const numeros = new Set();
  for (let off = 0; ; ) {
    const lote = rest_(cfg, 'get', 'agenda_inmuebles?select=numero_inmueble&empresa_id=eq.' + cfg.empresaId + '&order=numero_inmueble&limit=1000&offset=' + off);
    if (!lote.length) break;
    lote.forEach(i => numeros.add(Number(i.numero_inmueble)));
    off += lote.length;
    if (lote.length < 1000) break;
  }
  if (!numeros.size) throw new Error('Inventario vacío. Revisar antes de importar.');
  const fallos = [], porClave = new Map();
  hoja.getRange(previa + 1, 1, ultima - previa, 8).getValues().forEach((r,i) => {
    if (r.every(v => v === '' || v == null)) return;
    const fila = previa + 1 + i;
    try {
      const dato = prepararInteres_(r, cfg.empresaId, numeros, fila);
      if (!porClave.has(dato.clave)) porClave.set(dato.clave, { fila, dato });
    } catch (_) { fallos.push(fila); }
  });
  const filas = Array.from(porClave.values());
  function guardar(lote) {
    try {
      rest_(cfg, 'post', 'agenda_intereses_bot?on_conflict=empresa_id,clave', lote.map(x => x.dato), { Prefer: 'resolution=ignore-duplicates,return=minimal' });
    } catch (err) {
      if (!/^Supabase (400|409|422):/.test(err.message)) throw new Error('No se pudo importar el lote. Se conserva el punto de reintento.');
      if (lote.length === 1) { fallos.push(lote[0].fila); return; }
      const mitad = Math.floor(lote.length / 2);
      guardar(lote.slice(0, mitad)); guardar(lote.slice(mitad));
    }
  }
  if (!enSeco) {
    for (let i = 0; i < filas.length; i += 200) guardar(filas.slice(i, i + 200));
    p.setProperty('INTERESES_ULTIMA_FILA', String(fallos.length ? Math.min(...fallos)-1 : ultima));
  }
  const resumen = { enSeco, desde: previa+1, hasta: ultima, unicos: filas.length, sinInmueble: filas.filter(x => x.dato.numero_inmueble === null).length, fallos };
  Logger.log(JSON.stringify(resumen));
  if (fallos.length) throw new Error('Revisar filas de INTERESES: ' + fallos.slice(0,20).join(', '));
  return resumen;
}

function parsearFechaBot_(s) { // «12/08/2026 16:43:40» = día/mes/año, hora de Bogotá
  const m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const local = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0)));
  if (local.getUTCFullYear() !== +m[3] || local.getUTCMonth() !== +m[2]-1 || local.getUTCDate() !== +m[1]
      || local.getUTCHours() !== +m[4] || local.getUTCMinutes() !== +m[5]) return null;
  return new Date(local.getTime() + 5 * 3600000);
}

/** Deja todo corriendo solo cada hora. Ejecutar una sola vez (ya ejecutado el 2026-11-05). */
function crearActivadores() {
  ScriptApp.getProjectTriggers().filter(t => ['importarCitasCalendar', 'importarInteresesBot'].includes(t.getHandlerFunction())).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('importarCitasCalendar').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('importarInteresesBot').timeBased().everyHours(1).create();
}

/**
 * ===== IMPORTAR A LA AGENDA (con datos del cliente) — autorizado por Felipe el 2026-11-05 =====
 * Copia las citas de los Calendar DIRECTO a la tabla agenda_citas (nombre, correo y teléfono incluidos), para ver todo en
 * citas.patrimonios.co. Es seguro correrla varias veces: no repite las que ya existen (evento_calendar_id), mueve las que
 * cambiaron de fecha u hora en Calendar y cancela las futuras importadas que allí se borraron (solo dentro de la ventana
 * de lectura). No envía correos por sí sola.
 * Antes de correrla: poner IMPORTAR_DESDE = 2026-01-01 en las propiedades del script.
 * Orden: 1) PRUEBA_agendaEnSeco() (no guarda, muestra cuántas y cuáles no encuentran inmueble)  2) importarCitasAAgenda().
 */
function mapaAgenda_(cfg) {
  const asesores = {}; rest_(cfg, 'get', 'agenda_asesores?select=id,nombre&empresa_id=eq.' + cfg.empresaId).forEach(a => { asesores[a.nombre] = a.id; });
  const inmuebles = {}; let off = 0;
  for (;;) {
    const lote = rest_(cfg, 'get', 'agenda_inmuebles?select=id,numero_inmueble&empresa_id=eq.' + cfg.empresaId + '&limit=1000&offset=' + off);
    lote.forEach(i => { inmuebles[i.numero_inmueble] = i.id; });
    if (lote.length < 1000) break; off += 1000;
  }
  return { asesores: asesores, inmuebles: inmuebles };
}

function citaDeEvento_(ev, cal, pb, mapa, empresaId) {
  const ini = ev.getStartTime(), fin = ev.getEndTime(), ahora = new Date();
  const fecha = Utilities.formatDate(ini, TZ_IMP, 'yyyy-MM-dd');
  const hi = Utilities.formatDate(ini, TZ_IMP, 'HH:mm:ss'), hf = Utilities.formatDate(fin, TZ_IMP, 'HH:mm:ss');
  const inmuebleId = pb.inmueble ? (mapa.inmuebles[pb.inmueble] || null) : null;
  const asesorId = mapa.asesores[pb.asesor || cal.asesor] || mapa.asesores[cal.asesor] || null;
  return {
    empresa_id: empresaId, evento_calendar_id: ev.getId(), inmueble_id: inmuebleId, asesor_id: asesorId,
    fecha: fecha, hora_inicio: hi, hora_fin: hf > hi ? hf : hi.slice(0, 3) + '59:00',
    cliente_nombre: pb.nombre || 'Cliente de Calendar', cliente_telefono: pb.telefono || '', cliente_email: pb.email || '',
    estado: fin < ahora ? 'completada' : 'confirmada',
    tipo_cita: inmuebleId ? 'visita_cliente' : 'otro', titulo: inmuebleId ? '' : (ev.getTitle() || 'Cita importada'),
    direccion_libre: inmuebleId ? '' : (pb.direccion || ev.getLocation() || ''),
    notas: 'Importada de Google Calendar (' + cal.ciudad + ')' + (pb.inmueble && !inmuebleId ? ' · inmueble Nº ' + pb.inmueble + ' no encontrado' : ''),
    es_prueba: false,
  };
}

function PRUEBA_agendaEnSeco() {
  const cfg = propsImp_(), v = ventana_(cfg), mapa = mapaAgenda_(cfg);
  CALENDARIOS.forEach(cal => {
    let n = 0, sinInm = 0, sinAs = 0;
    CalendarApp.getCalendarById(cal.id).getEvents(v.desde, v.hasta).forEach(ev => {
      const pb = parsearDescripcion_(ev.getDescription());
      if (!pb.email && !pb.telefono && !pb.inmueble) return;
      const c = citaDeEvento_(ev, cal, pb, mapa, cfg.empresaId); n++;
      if (!c.inmueble_id) sinInm++; if (!c.asesor_id) sinAs++;
    });
    Logger.log('[' + cal.ciudad + '] ' + n + ' citas · sin inmueble encontrado: ' + sinInm + ' · sin asesor: ' + sinAs);
  });
}

function importarCitasAAgenda() {
  const cfg = propsImp_(), v = ventana_(cfg), mapa = mapaAgenda_(cfg);
  const existentes = {}, repetidos = {};
  for (let off = 0; ; off += 1000) {
    const lote = rest_(cfg, 'get', 'agenda_citas?select=id,evento_calendar_id,estado,fecha,hora_inicio,hora_fin,notas&evento_calendar_id=not.is.null&empresa_id=eq.' + cfg.empresaId + '&order=id&limit=1000&offset=' + off);
    lote.forEach(c => { if (existentes[c.evento_calendar_id]) repetidos[c.evento_calendar_id] = true; existentes[c.evento_calendar_id] = c; });
    if (lote.length < 1000) break;
  }
  // También se reconocen las que ya entraron por el importador .ics de la plataforma (mismo identificador con «ics:»).
  const yaEsta = id => existentes[id] || existentes['ics:' + id];
  const nuevas = [], visto = {}, enCalendar = {}, fallidas = []; let fallos = 0;
  CALENDARIOS.forEach(cal => {
    CalendarApp.getCalendarById(cal.id).getEvents(v.desde, v.hasta).forEach(ev => {
      if (ev.getTag && ev.getTag('agendaCitaId')) return; // la escribió el puente: ya está en la plataforma
      const pb = parsearDescripcion_(ev.getDescription());
      if (!pb.email && !pb.telefono && !pb.inmueble) return;
      const id = ev.getId(), cita = citaDeEvento_(ev, cal, pb, mapa, cfg.empresaId);
      visto[id] = true;
      (enCalendar[id] = enCalendar[id] || []).push(cita);
      if (!yaEsta(id)) nuevas.push(cita);
    });
  });
  const hoy = Utilities.formatDate(new Date(), TZ_IMP, 'yyyy-MM-dd');
  const pasadas = nuevas.filter(c => c.fecha < hoy), futuras = nuevas.filter(c => c.fecha >= hoy);
  // Las pasadas no pasan por el control de choques: van por lotes. Si un lote falla, se reintenta fila por fila.
  for (let i = 0; i < pasadas.length; i += 50) {
    const lote = pasadas.slice(i, i + 50);
    try { rest_(cfg, 'post', 'agenda_citas', lote, { Prefer: 'return=minimal' }); }
    catch (e) { lote.forEach(c => { try { rest_(cfg, 'post', 'agenda_citas', [c], { Prefer: 'return=minimal' }); } catch (e2) { fallos++; Logger.log('FALLÓ ' + c.evento_calendar_id + ' ' + c.fecha + ': ' + e2.message); } }); }
  }
  // Las de hoy en adelante van una por una: si chocan con otra, se registra en el log y se sigue.
  futuras.forEach(c => { try { rest_(cfg, 'post', 'agenda_citas', [c], { Prefer: 'return=minimal' }); } catch (e) { fallos++; fallidas.push(c.fecha + ' ' + c.hora_inicio.slice(0, 5) + ' · ' + c.cliente_nombre); Logger.log('FALLÓ ' + c.evento_calendar_id + ' ' + c.fecha + ': ' + e.message); } });
  // Solo se tocan citas que este script importó, de hoy en adelante y dentro de la ventana leída: nada creado en la
  // plataforma, nada del pasado y nada que quede fuera de lo que se miró en Calendar.
  const hasta = Utilities.formatDate(v.hasta, TZ_IMP, 'yyyy-MM-dd');
  const propia = (id, c) => c.estado === 'confirmada' && id.indexOf('ics:') !== 0 && /^Importada de Google Calendar/.test(c.notas || '') && c.fecha >= hoy && c.fecha < hasta;
  let canceladas = 0, movidas = 0;
  Object.keys(existentes).forEach(id => {
    const c = existentes[id];
    if (!propia(id, c)) return;
    try {
      if (!visto[id]) {
        rest_(cfg, 'patch', 'agenda_citas?id=eq.' + c.id, { estado: 'cancelada', motivo_cancelacion: 'Eliminada en Google Calendar' }, { Prefer: 'return=minimal' }); canceladas++;
        return;
      }
      // Los eventos repetitivos comparten identificador: no se mueven solos.
      if (repetidos[id] || enCalendar[id].length !== 1) return;
      const n = enCalendar[id][0];
      if (n.fecha === c.fecha && n.hora_inicio === c.hora_inicio && n.hora_fin === c.hora_fin) return;
      rest_(cfg, 'patch', 'agenda_citas?id=eq.' + c.id, { fecha: n.fecha, hora_inicio: n.hora_inicio, hora_fin: n.hora_fin }, { Prefer: 'return=minimal' }); movidas++;
    } catch (e) { fallos++; Logger.log('FALLÓ al actualizar ' + id + ' ' + c.fecha + ': ' + e.message); }
  });
  Logger.log('Listo. Nuevas: ' + nuevas.length + ' (pasadas ' + pasadas.length + ', futuras ' + futuras.length + ') · fallos: ' + fallos + ' · movidas: ' + movidas + ' · canceladas: ' + canceladas);
  return { fallidas: fallidas };
}
