/**
 * Lector de leads de portales → sistema nuevo (Edge Function registrar-lead).
 * Se pega como archivo NUEVO en el Apps Script ligado a la hoja «Contactos» («Extraer Metrocuadrado»). No modifica
 * la hoja ni las macros existentes: solo LEE las filas recientes de Ciencuadras, Metrocuadrado y FincaRaiz y las
 * envía al sistema, que guarda cada lead una vez y resuelve el inmueble por el CÓDIGO del portal (nunca por la
 * columna «Inmueble» que llena la macro vieja, que es la que se cruza).
 *
 * Configuración (Proyecto → Configuración → Propiedades de la secuencia de comandos):
 *   LEADS_URL     = https://ykiuuxludyonkhywtmgu.supabase.co/functions/v1/registrar-lead
 *   LEADS_SECRET  = (el mismo valor del secreto LEADS_SECRET de la función; no se pega en el código)
 * Activador: ejecutarLectorLeads cada 5 minutos (Activadores → Añadir → basado en tiempo).
 * Es seguro ejecutarlo varias veces: el sistema ignora lo ya recibido (llave portal + id del mensaje).
 */

var LEADS_DIAS_ATRAS = 3;      // solo mira filas de los últimos días
var LEADS_MAX_FILAS = 150;     // y como máximo las últimas N filas de cada pestaña

function ejecutarLectorLeads() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('LEADS_URL');
  var secreto = props.getProperty('LEADS_SECRET');
  if (!url || !secreto) throw new Error('Faltan las propiedades LEADS_URL y LEADS_SECRET.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    var libro = SpreadsheetApp.getActiveSpreadsheet();
    var enviados = 0, errores = 0;
    // Ciencuadras NO se lee desde la hoja: la macro vieja solo ve parte del correo. Se lee por Gmail API con
    // lector-leads-gmail.gs (proyecto «Vigilante de correos»). Si se leyera aquí también, saldrían dos ids por lead.
    var origenes = [
      { hoja: 'Metrocuadrado', portal: 'metrocuadrado', leer: leerFilaMetrocuadrado_ },
      { hoja: 'FincaRaiz', portal: 'fincaraiz', leer: leerFilaFincaRaiz_ }
    ];
    origenes.forEach(function (o) {
      var hoja = libro.getSheetByName(o.hoja);
      if (!hoja || hoja.getLastRow() < 2) return;
      var ultima = hoja.getLastRow();
      // Lo más nuevo suele estar arriba y también puede haber filas nuevas abajo: se revisan ambos extremos.
      var filas = {};
      var arriba = hoja.getRange(2, 1, Math.min(LEADS_MAX_FILAS, ultima - 1), 12).getValues();
      arriba.forEach(function (f, i) { filas[2 + i] = f; });
      if (ultima - 1 > LEADS_MAX_FILAS) {
        var desde = Math.max(2 + LEADS_MAX_FILAS, ultima - LEADS_MAX_FILAS + 1);
        var abajo = hoja.getRange(desde, 1, ultima - desde + 1, 12).getValues();
        abajo.forEach(function (f, i) { filas[desde + i] = f; });
      }
      var limite = new Date().getTime() - LEADS_DIAS_ATRAS * 86400000;
      Object.keys(filas).forEach(function (n) {
        var lead = o.leer(filas[n]);
        if (!lead || !lead.mensaje_id) return;
        var t = new Date(lead.recibido_en).getTime();
        if (isNaN(t) || t < limite) return;
        lead.portal = o.portal;
        lead.buzon = 'contactos';
        var clave = 'L:' + o.portal + ':' + lead.mensaje_id;
        if (props.getProperty(clave)) return;               // ya aceptado por el sistema
        try {
          var r = UrlFetchApp.fetch(url, {
            method: 'post', contentType: 'application/json', muteHttpExceptions: true,
            headers: { 'x-leads-secret': secreto }, payload: JSON.stringify(lead)
          });
          if (r.getResponseCode() === 200) { props.setProperty(clave, '1'); enviados++; }
          else { errores++; Logger.log('Lead ' + o.portal + ' fila ' + n + ': HTTP ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200)); }
        } catch (e) { errores++; Logger.log('Lead ' + o.portal + ' fila ' + n + ': ' + e.message); }
      });
    });
    Logger.log('Leads enviados: ' + enviados + ' · con error: ' + errores);
  } finally { lock.releaseLock(); }
}

/** Ciencuadras: A fecha · B nombre · C teléfono · D email · E código · H cuerpo · L id Gmail. */
function leerFilaCiencuadras_(f) {
  var cuerpo = String(f[7] || '');
  var op = /Tipo de transacci[oó]n:\s*(Arriendo|Venta)/i.exec(cuerpo);
  return {
    mensaje_id: String(f[11] || '').trim(), recibido_en: aFechaIso_(f[0]), nombre: String(f[1] || ''), telefono: String(f[2] || ''),
    email: String(f[3] || ''), codigo_portal: String(f[4] || ''), url_portal: '', operacion: op ? op[1].toLowerCase() : '',
    mensaje: ''   // el cuerpo trae la cédula y datos financieros del cliente: no se envían
  };
}

/** Metrocuadrado: A fecha · B nombre · C teléfono · D email · E mensaje · H URL · I código · L MessageId. */
function leerFilaMetrocuadrado_(f) {
  return {
    mensaje_id: String(f[11] || '').trim(), recibido_en: aFechaIso_(f[0]), nombre: String(f[1] || ''), telefono: String(f[2] || ''),
    email: String(f[3] || ''), codigo_portal: String(f[8] || ''), url_portal: String(f[7] || ''), operacion: '',
    mensaje: String(f[4] || '')
  };
}

/** FincaRaiz: A fecha · B nombre · C teléfono · D email · E mensaje · G enlace · H referencia (sin id de Gmail). */
function leerFilaFincaRaiz_(f) {
  var ref = String(f[7] || '').trim();
  var email = String(f[3] || '').trim().toLowerCase();
  if (!ref || !email) return null;
  var fecha = aFechaIso_(f[0]);
  return {
    // Esta hoja no guarda el id del correo: se arma uno estable con día + correo + referencia del anuncio.
    mensaje_id: 'fr:' + fecha.slice(0, 10) + ':' + email + ':' + ref, recibido_en: fecha, nombre: String(f[1] || ''),
    telefono: String(f[2] || ''), email: email, codigo_portal: ref, url_portal: String(f[6] || ''), operacion: '',
    mensaje: String(f[4] || '')
  };
}

/** «27/11/2026» o «26/11/2026 21:26:17» (día/mes/año, hora de Colombia) o un objeto Date → ISO. */
function aFechaIso_(v) {
  if (v instanceof Date) return v.toISOString();
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(String(v || '').trim());
  if (!m) return '';
  function d2(x) { return ('0' + x).slice(-2); }
  return m[3] + '-' + d2(m[2]) + '-' + d2(m[1]) + 'T' + d2(m[4] || 0) + ':' + d2(m[5] || 0) + ':' + d2(m[6] || 0) + '-05:00';
}

/* ───────────────────────── SIMULACIÓN (no envía nada) ─────────────────────────
 * simularLectorLeads(): lee las mismas filas que ejecutarLectorLeads y deja en una pestaña NUEVA, «Lectura_Sistema»,
 * lo que el sistema nuevo entendería de cada una, al lado de lo que puso la macro vieja. NO llama a registrar-lead,
 * NO escribe en las pestañas existentes y NO copia correo, teléfono ni cédula: solo indica si el dato existe o es válido.
 * Se ejecuta a mano (Ejecutar → simularLectorLeads) cuantas veces se quiera; reescribe solo su propia pestaña.
 * Para Ciencuadras calcula el número con la misma regla del sistema (código «155650-691» → 691). Para Metrocuadrado y
 * FincaRaiz el número lo resuelve el sistema con el código del portal: aquí se muestra solo el código leído. */
var SIM_DIAS_ATRAS = 30;
var SIM_MAX_FILAS = 300;
var SIM_PESTANA = 'Lectura_Sistema';

function simularLectorLeads() {
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  var origenes = [
    { hoja: 'Ciencuadras', portal: 'ciencuadras', leer: leerFilaCiencuadras_, colMacro: 9, colEstado: 10 },
    { hoja: 'Metrocuadrado', portal: 'metrocuadrado', leer: leerFilaMetrocuadrado_, colMacro: 9, colEstado: 10 },
    { hoja: 'FincaRaiz', portal: 'fincaraiz', leer: leerFilaFincaRaiz_, colMacro: 9, colEstado: 10 }
  ];
  var limite = new Date().getTime() - SIM_DIAS_ATRAS * 86400000;
  var tabla = [];
  var resumen = {};
  origenes.forEach(function (o) {
    var hoja = libro.getSheetByName(o.hoja);
    var r = resumen[o.portal] = { leidas: 0, validas: 0, con_aviso: 0, difieren: 0, sin_id: 0 };
    if (!hoja || hoja.getLastRow() < 2) return;
    var filas = filasRecientes_(hoja, SIM_MAX_FILAS);
    Object.keys(filas).forEach(function (n) {
      var f = filas[n];
      var lead = o.leer(f);
      var fechaIso = lead ? lead.recibido_en : aFechaIso_(f[0]);
      var t = fechaIso ? new Date(fechaIso).getTime() : NaN;
      if (isNaN(t) || t < limite) return;
      r.leidas++;
      var avisos = [];
      if (!lead) { avisos.push('La fila no se pudo leer (¿falta referencia o correo?)'); }
      else {
        if (!lead.mensaje_id) { avisos.push('Sin id de mensaje'); r.sin_id++; }
        if (!lead.codigo_portal) avisos.push('Sin código del portal');
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(lead.email || '').trim())) avisos.push('Correo ausente o inválido');
        if (String(lead.telefono || '').replace(/\D/g, '').length < 7) avisos.push('Teléfono ausente o corto');
        if (!String(lead.nombre || '').trim()) avisos.push('Sin nombre');
      }
      var sistema = '';
      if (lead && o.portal === 'ciencuadras') {
        var m = /^\d+-(\d{1,6})$/.exec(String(lead.codigo_portal || '').trim());
        sistema = m ? Number(m[1]) : '';
        if (!m && lead.codigo_portal) avisos.push('Código con formato distinto al habitual');
      } else if (lead) { sistema = 'lo resuelve el sistema'; }
      var macro = String(f[o.colMacro] == null ? '' : f[o.colMacro]).trim();
      var estadoMacro = String(f[o.colEstado] == null ? '' : f[o.colEstado]).trim();
      var coincide = '';
      if (o.portal === 'ciencuadras' && sistema !== '') {
        coincide = String(sistema) === macro ? 'sí' : 'NO';
        if (coincide === 'NO') { r.difieren++; avisos.push('El número no coincide con el de la macro'); }
      }
      if (!macro) avisos.push('La macro no llenó el número de inmueble');
      if (avisos.length) r.con_aviso++; else r.validas++;
      tabla.push([t, 
        o.portal, o.hoja + ' fila ' + n, Utilities.formatDate(new Date(t), 'America/Bogota', 'dd/MM/yyyy HH:mm'),
        lead ? String(lead.mensaje_id || '').slice(0, 10) : '', lead ? lead.codigo_portal : '', lead ? (lead.operacion || '') : '',
        sistema, macro, estadoMacro, coincide, avisos.join(' · ')
      ]);
    });
  });
  tabla.sort(function (a, b) { var pa = a[11] ? 1 : 0, pb = b[11] ? 1 : 0; return pb - pa || b[0] - a[0]; });   // primero las filas con avisos
  tabla = tabla.map(function (x) { return x.slice(1); });
  var hojaSim = libro.getSheetByName(SIM_PESTANA) || libro.insertSheet(SIM_PESTANA);
  hojaSim.clear();
  var cab = ['Portal', 'Origen', 'Fecha', 'Id (inicio)', 'Código del portal', 'Operación leída', 'Número según el sistema nuevo', 'Número que puso la macro', 'Estado macro', '¿Coincide?', 'Avisos'];
  var encabezado = [['Simulación del lector de leads · ' + Utilities.formatDate(new Date(), 'America/Bogota', 'dd/MM/yyyy HH:mm') + ' · últimos ' + SIM_DIAS_ATRAS + ' días · no se envió nada ni se guardó correo/teléfono']];
  hojaSim.getRange(1, 1, 1, 1).setValues(encabezado).setFontWeight('bold');
  var fila = 3;
  hojaSim.getRange(fila, 1, 1, 6).setValues([['Resumen', 'Leídas', 'Sin avisos', 'Con avisos', 'No coinciden con la macro', 'Sin id']]).setFontWeight('bold');
  Object.keys(resumen).forEach(function (p) {
    fila++;
    var r = resumen[p];
    hojaSim.getRange(fila, 1, 1, 6).setValues([[p, r.leidas, r.validas, r.con_aviso, r.difieren, r.sin_id]]);
  });
  fila += 2;
  hojaSim.getRange(fila, 1, 1, cab.length).setValues([cab]).setFontWeight('bold').setBackground('#e8eef5');
  if (tabla.length) hojaSim.getRange(fila + 1, 1, tabla.length, cab.length).setValues(tabla);
  hojaSim.setFrozenRows(fila);
  hojaSim.autoResizeColumns(1, cab.length);
  Logger.log('Simulación lista: ' + tabla.length + ' filas en la pestaña «' + SIM_PESTANA + '».');
}

/** Las últimas `max` filas por arriba y por abajo de la pestaña (la más nueva puede estar en cualquiera de los extremos). */
function filasRecientes_(hoja, max) {
  var ultima = hoja.getLastRow();
  var filas = {};
  var arriba = hoja.getRange(2, 1, Math.min(max, ultima - 1), 12).getValues();
  arriba.forEach(function (f, i) { filas[2 + i] = f; });
  if (ultima - 1 > max) {
    var desde = Math.max(2 + max, ultima - max + 1);
    hoja.getRange(desde, 1, ultima - desde + 1, 12).getValues().forEach(function (f, i) { filas[desde + i] = f; });
  }
  return filas;
}
