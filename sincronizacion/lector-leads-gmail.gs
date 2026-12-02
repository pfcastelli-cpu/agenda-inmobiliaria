/**
 * Lector de leads de CIENCUADRAS por Gmail API → sistema nuevo (Edge Function registrar-lead).
 *
 * Por qué existe: la macro vieja (GmailApp) solo ve el buzón de la cuenta que la ejecuta y dejaba fuera más de la mitad de
 * los leads de Ciencuadras (14 días: ~110 leads distintos en Gmail contra 43 filas en la hoja). Los correos de Ciencuadras
 * llegan a soporte@ e info@ (los mismos mensajes en ambos). Este lector los lee directo con la cuenta de servicio.
 *
 * Dónde se pega: archivo NUEVO en el proyecto de Apps Script «Vigilante de correos» (ya tiene SA_EMAIL / SA_PRIVATE_KEY y las
 * funciones gmail_ / verificarBuzonPermitido_). Más abajo están los lectores de FincaRaíz (publicidad@) y Metrocuadrado
 * (solicitudes@); los tres corren con ejecutarLectorLeadsGmail. Ya no hace falta lector-leads-contactos.gs para portales.
 *
 * Solo LEE Gmail. No envía, no borra ni marca correos. No manda al sistema la cédula ni los datos financieros del cliente.
 *
 * Configuración (propiedades del script, además de las del vigilante):
 *   LEADS_URL     = https://ykiuuxludyonkhywtmgu.supabase.co/functions/v1/registrar-lead
 *   LEADS_SECRET  = mismo valor del secreto LEADS_SECRET de la función (no se pega en el código)
 *   LEADS_BUZONES = (opcional) lista separada por comas; por defecto soporte@ e info@
 *
 * Uso: 1) simularLectorLeadsGmail()  → solo cuenta y muestra totales en el registro; no envía nada.
 *      2) ejecutarLectorLeadsGmail() → envía a registrar-lead; ponerle un activador cada 5 minutos.
 * Es seguro repetirlo: el id que se envía es estable (ver idDeLead_) y el sistema ignora lo ya recibido.
 */
var LG = {
  REMITENTE: 'notificador@ciencuadras.com',
  BUZONES: ['soporte@patrimonios.co', 'info@patrimonios.co'],
  DIAS_ATRAS: 3,
  DIAS_SIMULACION: 14,
  MAX_POR_CORRIDA: 150
};

function ejecutarLectorLeadsGmail() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('LEADS_URL');
  var secreto = props.getProperty('LEADS_SECRET');
  if (!url || !secreto) throw new Error('Faltan las propiedades LEADS_URL y LEADS_SECRET.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    podarVistos_(props);
    OMITIR_ = true;   // en la corrida automática no se vuelven a descargar correos ya registrados
    var rc = leerLeadsCiencuadras_(LG.DIAS_ATRAS), rf = leerLeadsFincaRaiz_(LF.DIAS_ATRAS);   // los ids no chocan: «cc:» y «fr:»
    var rm = leerLeadsMetrocuadrado_(LM.DIAS_ATRAS);                                          // «mc:»
    var r = { leads: rc.leads.concat(rf.leads, rm.leads), ilegibles: rc.ilegibles + rf.ilegibles + rm.ilegibles };
    var enviados = 0, errores = 0, yaVistos = 0, t0 = Date.now();
    r.leads.forEach(function (lead) {
      if (enviados + errores >= LG.MAX_POR_CORRIDA || Date.now() - t0 > 270000) return;
      var clave = 'LG:' + lead.mensaje_id;
      if (props.getProperty(clave)) { marcarProcesado_(lead.mensaje_id); yaVistos++; return; }
      try {
        var resp = UrlFetchApp.fetch(url, {
          method: 'post', contentType: 'application/json', muteHttpExceptions: true,
          headers: { 'x-leads-secret': secreto }, payload: JSON.stringify(prepararLead_(lead))
        });
        if (resp.getResponseCode() === 200) { props.setProperty(clave, String(Date.now())); enviados++; marcarProcesado_(lead.mensaje_id); }
        else { errores++; Logger.log('Lead ciencuadras: HTTP ' + resp.getResponseCode() + ' ' + resp.getContentText().slice(0, 200)); }
      } catch (e) { errores++; Logger.log('Lead ciencuadras: ' + e.message); }
    });
    Logger.log('Portales · enviados: ' + enviados + ' · ya vistos: ' + yaVistos + ' · con error: ' + errores + ' · ilegibles: ' + r.ilegibles);
  } finally { lock.releaseLock(); }
}

/**
 * Una sola vez, a mano: les pone la dirección del anuncio a los leads que ya se habían enviado sin ella (últimos 10 días).
 * Solo reenvía los que ya constan como registrados; el sistema no los duplica, apenas completa el enlace que falta.
 */
function completarEnlacesLeads() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('LEADS_URL');
  var secreto = props.getProperty('LEADS_SECRET');
  if (!url || !secreto) throw new Error('Faltan las propiedades LEADS_URL y LEADS_SECRET.');
  OMITIR_ = false;
  var todos = leerLeadsCiencuadras_(10).leads.concat(leerLeadsFincaRaiz_(10).leads, leerLeadsMetrocuadrado_(10).leads);
  var completados = 0, sinEnlace = 0, errores = 0, pendientes = 0, t0 = Date.now();
  todos.forEach(function (lead) {
    if (!props.getProperty('LG:' + lead.mensaje_id)) return;   // los no registrados los toma la corrida normal
    if (Date.now() - t0 > 270000) { pendientes++; return; }
    prepararLead_(lead);
    if (!lead.url_portal) { sinEnlace++; return; }
    try {
      var r = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'x-leads-secret': secreto }, payload: JSON.stringify(lead) });
      if (r.getResponseCode() === 200) completados++; else errores++;
    } catch (e) { errores++; }
  });
  Logger.log('Enlaces · enviados: ' + completados + ' · sin enlace en el correo: ' + sinEnlace + ' · con error: ' + errores + ' · sin alcanzar: ' + pendientes);
}

/** No envía nada y no guarda datos personales: solo muestra totales en el registro de ejecución. */
function simularLectorLeadsGmail() {
  var r = leerLeadsCiencuadras_(LG.DIAS_SIMULACION);
  var porDia = {}, sinCodigo = 0, porOperacion = {};
  r.leads.forEach(function (l) {
    var d = Utilities.formatDate(new Date(l.recibido_en), 'America/Bogota', 'yyyy-MM-dd');
    porDia[d] = (porDia[d] || 0) + 1;
    if (!/^\d+-\d{1,6}$/.test(l.codigo_portal)) sinCodigo++;
    porOperacion[l.operacion || 'sin dato'] = (porOperacion[l.operacion || 'sin dato'] || 0) + 1;
  });
  Logger.log(JSON.stringify({
    ventana_dias: LG.DIAS_SIMULACION, correos_leidos: r.correos, leads_distintos: r.leads.length,
    con_enlace_en_el_correo: r.leads.filter(function (l) { return l.enlace_seguimiento; }).length,
    prueba_de_enlace: r.leads.slice(-3).map(function (l) { return anuncioCiencuadras_(l.enlace_seguimiento) || 'sin enlace'; }),
    ilegibles: r.ilegibles, repetidos_descartados: r.repetidos, codigo_con_formato_raro: sinCodigo,
    por_operacion: porOperacion, por_dia: porDia
  }));
}

/** Lee los correos de Ciencuadras de los buzones y devuelve los leads distintos (misma persona + mismo inmueble = uno). */
function leerLeadsCiencuadras_(dias) {
  var props = PropertiesService.getScriptProperties();
  var propia = String(props.getProperty('LEADS_BUZONES') || '').toLowerCase().split(/[;,\s]+/).filter(String);
  var buzones = propia.length ? propia : LG.BUZONES;
  var desde = Utilities.formatDate(new Date(Date.now() - dias * 86400000), 'America/Bogota', 'yyyy/MM/dd');
  var vistos = {}, leads = [], correos = 0, ilegibles = 0, repetidos = 0;
  buzones.forEach(function (b) {
    verificarBuzonPermitido_(b);
    var ids = [], tok = '';
    do {
      var lista = gmail_(b, '/messages', { q: 'from:' + LG.REMITENTE + ' after:' + desde, maxResults: 500, pageToken: tok });
      (lista.messages || []).forEach(function (m) { ids.push(m.id); });
      tok = lista.nextPageToken || '';
    } while (tok);
    ids.forEach(function (id) {
      if (yaProcesado_(b, id)) return;
      correos++;
      var m = gmail_(b, '/messages/' + id, { format: 'full' });
      var lead = extraerLeadCiencuadras_(m);
      if (!lead) { ilegibles++; return; }
      anotar_(lead.mensaje_id, b, id);
      if (vistos[lead.mensaje_id]) { repetidos++; return; }   // el mismo correo en info@ y soporte@, o la misma persona preguntando de nuevo
      vistos[lead.mensaje_id] = 1;
      lead.portal = 'ciencuadras';
      lead.buzon = b;
      leads.push(lead);
    });
  });
  leads.sort(function (a, c) { return new Date(a.recibido_en) - new Date(c.recibido_en); });
  return { leads: leads, correos: correos, ilegibles: ilegibles, repetidos: repetidos };
}

/** Convierte un mensaje de la Gmail API en el lead que entiende registrar-lead. null si faltan nombre, teléfono, correo o código. */
function extraerLeadCiencuadras_(m) {
  var txt = '';
  (function rec(p) {
    if (!p) return;
    if (p.body && p.body.data && /text\//.test(p.mimeType || '')) {
      try { txt += ' ' + Utilities.newBlob(Utilities.base64DecodeWebSafe(p.body.data)).getDataAsString(); } catch (e) {}
    }
    (p.parts || []).forEach(rec);
  })(m.payload);
  var plano = txt.replace(/<[^>]+>/g, ' ')
    .replace(/&([aeiouAEIOU])acute;/g, function (_, v) { return { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú' }[v]; })
    .replace(/&ntilde;/g, 'ñ').replace(/&Ntilde;/g, 'Ñ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); })
    .replace(/\s+/g, ' ');   // los correos antiguos escriben «ó» como &oacute;: sin decodificar no se halla «Código»
  var nom = /Nombre(?: y apellido)?:\s*(.+?)\s+(?:C[eé]dula|Correo|Email|Tel[eé]fono|Celular)\s*:/i.exec(plano);
  var cor = /(?:Correo|Email):\s*([^\s<]+@[^\s<]+)/i.exec(plano);
  var tel = /(?:Tel[eé]fono|Celular):\s*([+\d][\d\s-]{5,})/i.exec(plano);
  // Dos formatos: «Código del inmueble: 155650-691» y el viejo «código del inmueble que le gustó: 155650-366» (o «Código: 155650-366»).
  var cod = /C[oó]digo del inmueble(?: que le gust[oó])?:\s*([\w-]+)/i.exec(plano) || /C[oó]digo:\s*(\d+-\d+)/i.exec(plano);
  if (!nom || !cor || !tel || !cod) return null;
  var op = /Tipo de transacci[oó]n:\s*(Arriendo|Venta)/i.exec(plano);
  var nombre = nom[1].trim(), email = cor[1].trim().toLowerCase(), telefono = tel[1].trim(), codigo = cod[1].trim();
  return {
    mensaje_id: idDeLead_(nombre, telefono, email, codigo),
    recibido_en: new Date(Number(m.internalDate)).toISOString(),
    nombre: nombre, telefono: telefono, email: email, codigo_portal: codigo, url_portal: '',
    enlace_seguimiento: enlaceDelCodigoCC_(txt, codigo),   // se convierte en url_portal justo antes de registrar
    operacion: op ? op[1].toLowerCase() : '',
    mensaje: ''   // el cuerpo trae cédula y datos financieros: no se envía
  };
}

/** El enlace que Ciencuadras pone sobre el «Código del inmueble» (en HTML) o justo debajo (en texto plano). */
function enlaceDelCodigoCC_(cuerpo, codigo) {
  var c = String(codigo).replace(/[^\w-]/g, '');
  var m = new RegExp('<a\\b[^>]*?href\\s*=\\s*["\'](https?:[^"\']+)["\'][^>]*>(?:\\s|&nbsp;|<[^>]*>)*' + c + '(?!\\d)', 'i').exec(cuerpo) ||
          new RegExp('digo(?: del inmueble)?(?: que le gust.{1,8})?:[\\s*]*' + c + '[\\s*]*<(https?://[^>\\s]+)>', 'i').exec(cuerpo);
  return m ? m[1].replace(/&amp;/g, '&') : '';
}

var ANUNCIO_CC_ = /^https?:\/\/(?:www\.)?ciencuadras\.com\/inmueble\/[\w%.-]+-\d{6,12}\/?(?:\?|$)/i;

/** Dirección real del anuncio. Solo abre el enlace de seguimiento de Ciencuadras (SendGrid) y no sigue más allá. '' si no se puede. */
function anuncioCiencuadras_(enlace) {
  var url = String(enlace || '');
  if (!ANUNCIO_CC_.test(url)) {
    if (!/^https:\/\/[\w-]+\.ct\.sendgrid\.net\/ls\/click\?/i.test(url)) return '';
    try {
      var r = UrlFetchApp.fetch(url, { followRedirects: false, muteHttpExceptions: true });
      var cab = r.getHeaders();
      url = String(cab.Location || cab.location || '');
    } catch (e) { return ''; }
  }
  return ANUNCIO_CC_.test(url) ? url.split('?')[0].replace(/^http:/i, 'https:') : '';
}

/** Deja el lead listo para enviar: cambia el enlace de seguimiento por la dirección del anuncio. */
function prepararLead_(lead) {
  if (lead.enlace_seguimiento) lead.url_portal = anuncioCiencuadras_(lead.enlace_seguimiento);
  delete lead.enlace_seguimiento;
  return lead;
}

/** Id estable: misma persona + mismo inmueble = mismo lead (igual que hacía la macro vieja), sin guardar datos personales en el id. */
function idDeLead_(nombre, telefono, email, codigo) {
  var base = [nombre, String(telefono).replace(/\D/g, '').slice(-10), email, codigo].join('|').toLowerCase();
  var h = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, base).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  return 'cc:' + h;
}

/* Memoria de correos ya registrados (6 h en caché): evita gastar el tiempo diario de Apps Script releyéndolos. */
var OMITIR_ = false, MSGS_ = {};
function claveMsg_(b, id) { return 'M:' + b.split('@')[0] + ':' + id; }
function yaProcesado_(b, id) { return OMITIR_ && !!CacheService.getScriptCache().get(claveMsg_(b, id)); }
function anotar_(mensajeId, b, id) { (MSGS_[mensajeId] = MSGS_[mensajeId] || []).push(claveMsg_(b, id)); }
function marcarProcesado_(mensajeId) {
  (MSGS_[mensajeId] || []).forEach(function (k) { CacheService.getScriptCache().put(k, '1', 21600); });
}

/** Borra las marcas locales de más de 10 días (el sistema nuevo igual ignora lo repetido). */
function podarVistos_(props) {
  var todas = props.getProperties(), limite = Date.now() - 10 * 86400000;
  Object.keys(todas).forEach(function (k) {
    if (k.indexOf('LG:') === 0 && Number(todas[k]) < limite) props.deleteProperty(k);
  });
}

// ======================================================================================================
// FINCARAÍZ por Gmail API. Los avisos «Tienes un nuevo mensaje» (noreply@fincaraiz.com.co) llegan a publicidad@
// (y, más adelante, a info@ cuando se redirijan los portales). La misma persona + el mismo inmueble da el mismo id
// aunque el correo aparezca en dos buzones, así que mover los portales a info@ no duplica leads.
// ======================================================================================================
var LF = {
  REMITENTE: 'noreply@fincaraiz.com.co',
  ASUNTO: 'Tienes un nuevo mensaje',
  BUZONES: ['publicidad@patrimonios.co', 'info@patrimonios.co'],   // se puede cambiar con la propiedad LEADS_BUZONES_FR
  DIAS_ATRAS: 3,
  DIAS_SIMULACION: 14
};

/** No envía nada: solo totales por campo y por día en el registro. */
function simularLectorFincaRaiz() {
  var r = leerLeadsFincaRaiz_(LF.DIAS_SIMULACION);
  var porDia = {}, porOp = {};
  r.leads.forEach(function (l) {
    var d = Utilities.formatDate(new Date(l.recibido_en), 'America/Bogota', 'MM-dd');
    porDia[d] = (porDia[d] || 0) + 1;
    porOp[l.operacion || 'sin dato'] = (porOp[l.operacion || 'sin dato'] || 0) + 1;
  });
  Logger.log(JSON.stringify({
    correos_leidos: r.correos, leads_distintos: r.leads.length, repetidos: r.repetidos, ilegibles: r.ilegibles,
    faltan: r.faltan, por_operacion: porOp, por_dia: porDia,
    con_enlace: r.leads.filter(function (l) { return l.url_portal; }).length,
    prueba_de_enlace: r.leads.slice(-3).map(function (l) { return l.url_portal || 'sin enlace'; })
  }));
}

function leerLeadsFincaRaiz_(dias) {
  var props = PropertiesService.getScriptProperties();
  var propia = String(props.getProperty('LEADS_BUZONES_FR') || '').toLowerCase().split(/[;,\s]+/).filter(String);
  var buzones = propia.length ? propia : LF.BUZONES;
  var desde = Utilities.formatDate(new Date(Date.now() - dias * 86400000), 'America/Bogota', 'yyyy/MM/dd');
  var vistos = {}, leads = [], correos = 0, ilegibles = 0, repetidos = 0, faltan = { nombre: 0, codigo: 0, telefono_y_email: 0 };
  buzones.forEach(function (b) {
    verificarBuzonPermitido_(b);
    var ids = [], tok = '';
    do {
      var lista = gmail_(b, '/messages', { q: 'from:' + LF.REMITENTE + ' subject:"' + LF.ASUNTO + '" after:' + desde, maxResults: 500, pageToken: tok });
      (lista.messages || []).forEach(function (m) { ids.push(m.id); });
      tok = lista.nextPageToken || '';
    } while (tok);
    ids.forEach(function (id) {
      if (yaProcesado_(b, id)) return;
      correos++;
      var res = extraerLeadFincaRaiz_(gmail_(b, '/messages/' + id, { format: 'full' }));
      if (!res.lead) {
        ilegibles++;
        res.faltan.forEach(function (k) { faltan[k]++; });
        return;
      }
      anotar_(res.lead.mensaje_id, b, id);
      if (vistos[res.lead.mensaje_id]) { repetidos++; return; }
      vistos[res.lead.mensaje_id] = 1;
      res.lead.portal = 'fincaraiz';
      res.lead.buzon = b;
      leads.push(res.lead);
    });
  });
  leads.sort(function (a, c) { return new Date(a.recibido_en) - new Date(c.recibido_en); });
  return { leads: leads, correos: correos, ilegibles: ilegibles, repetidos: repetidos, faltan: faltan };
}

/** Devuelve {lead, faltan}. lead = null si falta nombre, teléfono, correo o código del inmueble. */
function extraerLeadFincaRaiz_(m) {
  var html = '', plano = '';
  (function rec(p) {
    if (!p) return;
    if (p.body && p.body.data) {
      var t = '';
      try { t = Utilities.newBlob(Utilities.base64DecodeWebSafe(p.body.data)).getDataAsString(); } catch (e) {}
      if (/text\/html/.test(p.mimeType || '')) html += ' ' + t;
      else if (/text\/plain/.test(p.mimeType || '')) plano += ' ' + t;
    }
    (p.parts || []).forEach(rec);
  })(m.payload);
  var h = decodificarEntidadesFR_(html);
  var texto = decodificarEntidadesFR_((plano || html).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
  var nom = /nombre\s*<b>([^<]+)<\/b>/i.exec(h) || /nombre\s+(.+?)\s+(?:tel[eé]fono|e-?mail|correo|mensaje|contactar)/i.exec(texto);
  var tel = /(?:\+57\s?|0)?3\d{9}/.exec(texto) || /(?:\+57\s?|0)?3\d{9}/.exec(h);
  var cor = /Contactar por e-?mail al cliente interesado en tu inmueble\s*<a href="[^"]*\/([^\/"]+@[^\/"]+)"/i.exec(h) ||
            /Contactar por e-?mail al cliente interesado en tu inmueble\s+([^\s<]+@[^\s<]+)/i.exec(texto) ||
            /mailto:([^"'?\s<]+@[^"'?\s<]+)/i.exec(h);
  var cod = /fincaraiz\.com\.co\/[^\/\s"'<]+\/(\d{7,})\//i.exec(h) || /n[uú]mero de referencia\s*(?:<b>)?\s*(?:<a[^>]*>)?\s*(\d{7,})/i.exec(h);
  var faltan = [];
  if (!nom) faltan.push('nombre');
  if (!cod) faltan.push('codigo');
  if (!tel && !cor) faltan.push('telefono_y_email');   // basta con uno de los dos para poder contactar
  if (faltan.length) return { lead: null, faltan: faltan };
  var msj = /Mensaje:?\s*<b>([^<]+)<\/b>/i.exec(h);
  var op = /-en-(arriendo|venta)-/i.exec(h);
  var nombre = nom[1].trim(), telefono = tel ? tel[0].trim() : '', email = cor ? cor[1].trim().toLowerCase() : '', codigo = cod[1].trim();
  return {
    faltan: [],
    lead: {
      mensaje_id: idDeLeadFR_(nombre, telefono, email, codigo),
      recibido_en: new Date(Number(m.internalDate)).toISOString(),
      nombre: nombre, telefono: telefono, email: email, codigo_portal: codigo, url_portal: anuncioFincaRaiz_(html + ' ' + plano, codigo),
      operacion: op ? op[1].toLowerCase() : '',
      mensaje: msj ? msj[1].trim().slice(0, 500) : ''
    }
  };
}

/** Dirección del anuncio con ese número de referencia, aunque venga envuelta en un enlace de seguimiento. */
function anuncioFincaRaiz_(cuerpo, codigo) {
  var s = decodificarEntidadesFR_(cuerpo).replace(/%3A/gi, ':').replace(/%2F/gi, '/');
  var m = new RegExp('fincaraiz\\.com\\.co/((?:[^/\\s"\'<>?&=%]+/){1,3}' + String(codigo).replace(/\D/g, '') + ')(?!\\d)', 'i').exec(s);
  return m ? 'https://www.fincaraiz.com.co/' + m[1] : '';
}

function decodificarEntidadesFR_(s) {
  return String(s)
    .replace(/&([aeiouAEIOU])acute;/g, function (_, v) { return { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú' }[v]; })
    .replace(/&ntilde;/g, 'ñ').replace(/&Ntilde;/g, 'Ñ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); });
}

function idDeLeadFR_(nombre, telefono, email, codigo) {
  var base = [nombre, String(telefono).replace(/\D/g, '').slice(-10), email, codigo].join('|').toLowerCase();
  return 'fr:' + Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, base).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

// ======================================================================================================
// METROCUADRADO por Gmail API. Los avisos de contactenos@metrocuadrado.com llegan a solicitudes@ (y, más
// adelante, a info@). Las reglas de lectura son las mismas de la macro vieja (formato clásico y WhatsApp).
// ======================================================================================================
var LM = {
  REMITENTE: 'contactenos@metrocuadrado.com',
  BUZONES: ['solicitudes@patrimonios.co', 'info@patrimonios.co'],   // se puede cambiar con la propiedad LEADS_BUZONES_MC
  DIAS_ATRAS: 3,
  DIAS_SIMULACION: 14
};

/** No envía nada: solo totales (sin datos personales) en el registro. */
function simularLectorMetrocuadrado() {
  var r = leerLeadsMetrocuadrado_(LM.DIAS_SIMULACION);
  var porDia = {}, sin = { nombre: 0, codigo: 0, telefono: 0, email: 0 }, nombreRaro = 0, formatoCodigo = {};
  r.leads.forEach(function (l) {
    var d = Utilities.formatDate(new Date(l.recibido_en), 'America/Bogota', 'MM-dd');
    porDia[d] = (porDia[d] || 0) + 1;
    if (!l.nombre) sin.nombre++;
    else if (l.nombre.length > 50 || /[\d@<>:\/]/.test(l.nombre)) nombreRaro++;
    if (!l.codigo_portal) sin.codigo++;
    if (!l.telefono) sin.telefono++;
    if (!l.email) sin.email++;
    var f = l.codigo_portal.replace(/\d+/g, '9') || 'vacio';
    formatoCodigo[f] = (formatoCodigo[f] || 0) + 1;
  });
  Logger.log(JSON.stringify({
    correos_leidos: r.correos, leads_distintos: r.leads.length, repetidos: r.repetidos, ilegibles: r.ilegibles,
    sin_dato: sin, nombre_raro: nombreRaro, formato_codigo: formatoCodigo, por_buzon: r.porBuzon, por_dia: porDia,
    variedad: variedadMC_(r.leads)   // si un dato se repite demasiado, se está leyendo del pie del correo y no del cliente
  }));
}

function variedadMC_(leads) {
  var out = {};
  ['nombre', 'telefono', 'email', 'codigo_portal'].forEach(function (k) {
    var n = {};
    leads.forEach(function (l) { n[l[k]] = (n[l[k]] || 0) + 1; });
    var v = Object.keys(n).map(function (x) { return n[x]; });
    out[k] = { distintos: v.length, mas_repetido: Math.max.apply(null, v.concat(0)) };
  });
  return out;
}

function leerLeadsMetrocuadrado_(dias) {
  var props = PropertiesService.getScriptProperties();
  var propia = String(props.getProperty('LEADS_BUZONES_MC') || '').toLowerCase().split(/[;,\s]+/).filter(String);
  var buzones = propia.length ? propia : LM.BUZONES;
  var desde = Utilities.formatDate(new Date(Date.now() - dias * 86400000), 'America/Bogota', 'yyyy/MM/dd');
  var vistos = {}, leads = [], correos = 0, ilegibles = 0, repetidos = 0, porBuzon = {};
  buzones.forEach(function (b) {
    verificarBuzonPermitido_(b);
    var ids = [], tok = '';
    do {
      var lista = gmail_(b, '/messages', { q: 'from:' + LM.REMITENTE + ' after:' + desde, maxResults: 500, pageToken: tok });
      (lista.messages || []).forEach(function (m) { ids.push(m.id); });
      tok = lista.nextPageToken || '';
    } while (tok);
    porBuzon[b.split('@')[0]] = ids.length;
    ids.forEach(function (id) {
      if (yaProcesado_(b, id)) return;
      correos++;
      var lead = extraerLeadMetrocuadrado_(gmail_(b, '/messages/' + id, { format: 'full' }));
      if (!lead) { ilegibles++; return; }
      anotar_(lead.mensaje_id, b, id);
      if (vistos[lead.mensaje_id]) { repetidos++; return; }
      vistos[lead.mensaje_id] = 1;
      lead.portal = 'metrocuadrado';
      lead.buzon = b;
      leads.push(lead);
    });
  });
  leads.sort(function (a, c) { return new Date(a.recibido_en) - new Date(c.recibido_en); });
  return { leads: leads, correos: correos, ilegibles: ilegibles, repetidos: repetidos, porBuzon: porBuzon };
}

/** null si no hay forma de contactar a la persona (ni teléfono ni correo). */
function extraerLeadMetrocuadrado_(m) {
  var html = '', plano = '', asunto = '';
  ((m.payload && m.payload.headers) || []).forEach(function (h) { if (/^subject$/i.test(h.name)) asunto = h.value; });
  (function rec(p) {
    if (!p) return;
    if (p.body && p.body.data) {
      var t = '';
      try { t = Utilities.newBlob(Utilities.base64DecodeWebSafe(p.body.data)).getDataAsString(); } catch (e) {}
      if (/text\/html/.test(p.mimeType || '')) html += ' ' + t;
      else if (/text\/plain/.test(p.mimeType || '')) plano += '\n' + t;
    }
    (p.parts || []).forEach(rec);
  })(m.payload);
  var texto = [asunto, plano, textoDeHtmlMC_(html)].join('\n');

  var url = /https:\/\/www\.metrocuadrado\.com\/inmueble\/[^\s"'<>)\]]+/i.exec(html + '\n' + plano);
  var urlInmueble = url ? url[0] : '';
  var cod = /\/(\d+-M?\d+)(?=[\/?#]|$)/i.exec(urlInmueble) || /\b(\d+-M\d+)\b/i.exec(texto);
  var codigo = cod ? cod[1].toUpperCase() : '';

  var nombre = nombreMC_(campoMC_(texto, 'Nombre'));
  if (!nombre) {
    var n = /nombre\s*:?\s*([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ'.-]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ'.-]+){0,5}?)(?=\s+tel[eé]fono|\s+correo|\s+comentarios|\s+una respuesta|\s+atentamente|\n|$)/i.exec(texto);
    nombre = n ? nombreMC_(n[1]) : '';
  }
  var tel = /tel[eé]fono para contactar por whatsapp\s*:?\s*(\+?\d[\d \-()]{6,20})/i.exec(texto) ||
            /tel[eé]fono\s*:?\s*(\+?\d[\d \-()]{6,20})/i.exec(texto) ||
            /whatsapp\s*:?\s*(\+?\d[\d \-()]{6,20})/i.exec(texto);
  var telefono = tel ? tel[1].replace(/\D/g, '').replace(/^0+/, '') : '';

  var etiquetado = /(?:correo(?: del contacto)?|e-?mail)\s*:?\s*([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.exec(texto);
  var email = emailClienteMC_(etiquetado ? etiquetado[1] : '');
  if (!email) {
    (texto.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/ig) || []).some(function (c) { email = emailClienteMC_(c); return !!email; });
  }
  if (!telefono && !email) return null;

  var msj = /comentarios\s*:?\s*([\s\S]{1,350}?)(?=\s+recuerda que puedes ver|\s+atentamente|\n{2,}|$)/i.exec(texto);
  var op = /\/inmueble\/(arriendo|venta)-/i.exec(urlInmueble);
  var base = [nombre, telefono.slice(-10), email, codigo].join('|').toLowerCase();
  return {
    mensaje_id: 'mc:' + Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, base).map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join(''),
    recibido_en: new Date(Number(m.internalDate)).toISOString(),
    nombre: nombre, telefono: telefono, email: email, codigo_portal: codigo, url_portal: urlInmueble,
    operacion: op ? op[1].toLowerCase() : '',
    mensaje: msj ? limpiarMC_(msj[1]).slice(0, 500) : ''
  };
}

function campoMC_(texto, etiqueta) {
  var m = new RegExp(etiqueta + '\\s*:\\s*([^\\n\\r]+)', 'i').exec(texto) || new RegExp(etiqueta + '\\s+([^\\n\\r]+)', 'i').exec(texto);
  return m ? limpiarMC_(m[1]).replace(/^(strong|span)\s+/i, '') : '';
}

function limpiarMC_(s) {
  return String(s || '').replace(/<[^>]+>/g, ' ').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
}

function nombreMC_(s) {
  return limpiarMC_(s).replace(/\b(tel[eé]fono|correo|whatsapp|mensaje|comentarios?|una respuesta|atentamente)\b.*$/i, '').trim().slice(0, 80);
}

/** Descarta los correos del propio portal y los de la empresa: el que quede es el del cliente. */
function emailClienteMC_(s) {
  var e = String(s || '').trim().toLowerCase();
  return /@(?:[\w-]+\.)*(metrocuadrado\.com|avaldigitallabs\.com|amazonses\.com|patrimonios\.co)$/.test(e) ? '' : e;
}

function textoDeHtmlMC_(html) {
  var t = String(html || '').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/tr>/gi, '\n').replace(/<[^>]+>/g, ' ');
  return decodificarEntidadesFR_(t).replace(/&quot;/gi, '"').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}
