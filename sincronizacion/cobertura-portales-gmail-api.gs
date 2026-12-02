/**
 * Cobertura de portales con la Gmail API (SOLO LECTURA).
 *
 * Para qué: los leads de Ciencuadras, Metrocuadrado y FincaRaíz llegan a varios buzones de la empresa
 * (info@, solicitudes@, soporte@). Este script cuenta, buzón por buzón, los correos de cada portal de
 * los últimos días y los compara por día con las filas de la hoja «Contactos». Así se ve si la hoja
 * (y por tanto el sistema nuevo) está perdiendo leads.
 *
 * Dónde pegarlo: en el MISMO proyecto de Apps Script del «Vigilante de correos» (ya tiene la cuenta de
 * servicio, las propiedades SA_EMAIL / SA_PRIVATE_KEY y las funciones buzones_ / gmail_ / tokenDe_).
 * Es un archivo nuevo: no modifica nada del vigilante. No envía ni borra correos: solo lee Gmail y
 * escribe la pestaña «Cobertura_Portales» de la hoja Contactos.
 *
 * Propiedad opcional del script: COBERTURA_BUZONES (lista separada por comas). Si no existe se usan
 * los tres de abajo. Los buzones excluidos del vigilante (administradores) se rechazan igual.
 *
 * Cómo usarlo: elegir comprobarCoberturaPortalesApi y pulsar Ejecutar.
 */
const COB = {
  HOJA_ID: '1JWxmfzZnT5Lp5GDeX5zs77eAoeqHNUXh0XpjLHOOnu0',   // hoja «Contactos»
  DIAS: 14,
  BUZONES: ['info@patrimonios.co', 'solicitudes@patrimonios.co', 'soporte@patrimonios.co', 'publicidad@patrimonios.co'],
  // Búsquedas de Gmail por portal. Si un portal sale con 0 correos en todos los buzones, revisar el remitente.
  PORTALES: [
    { nombre: 'Ciencuadras',   pestana: 'Ciencuadras',   q: 'from:ciencuadras.com subject:"Contacto en Ciencuadras"' },
    { nombre: 'Metrocuadrado', pestana: 'Metrocuadrado', q: 'from:contactenos@metrocuadrado.com' },
    { nombre: 'FincaRaiz',     pestana: 'FincaRaiz',     q: 'from:noreply@fincaraiz.com.co subject:"Tienes un nuevo mensaje"' }
  ]
};

function comprobarCoberturaPortalesApi() {
  const props = PropertiesService.getScriptProperties();
  const propia = String(props.getProperty('COBERTURA_BUZONES') || '').toLowerCase().split(/[;,\s]+/).filter(String);
  const buzones = propia.length ? propia : COB.BUZONES;
  buzones.forEach(verificarBuzonPermitido_);

  const desde = new Date(Date.now() - COB.DIAS * 86400000);
  const tz = Session.getScriptTimeZone();
  const after = Utilities.formatDate(desde, tz, 'yyyy/MM/dd');
  const ss = SpreadsheetApp.openById(COB.HOJA_ID);

  const filas = [['Portal', 'Buzón', 'Correos en Gmail (' + COB.DIAS + ' días)', 'Notas']];
  const resumen = [['Portal', 'Día', 'Correos Gmail (todos los buzones)', 'Filas en la hoja', 'Diferencia (Gmail − hoja)']];

  COB.PORTALES.forEach(function (p) {
    const porDia = {};   // día -> correos (cuenta cada mensaje una vez por buzón; un correo enviado a 2 buzones cuenta 2)
    let total = 0;
    buzones.forEach(function (b) {
      let n = 0, nota = '';
      try {
        let token = '';
        do {
          const r = gmail_(b, '/messages', { q: p.q + ' after:' + after, maxResults: 500, pageToken: token });
          const ids = (r.messages || []).map(function (m) { return m.id; });
          // Fecha de cada mensaje (internalDate) para agrupar por día.
          for (let i = 0; i < ids.length; i += 40) {
            leerMetadatos_(b, ids.slice(i, i + 40)).forEach(function (m) {
              const d = Utilities.formatDate(new Date(Number(m.internalDate)), tz, 'yyyy-MM-dd');
              porDia[d] = (porDia[d] || 0) + 1;
              n++;
            });
          }
          token = r.nextPageToken || '';
        } while (token);
      } catch (e) {
        nota = 'ERROR: ' + String(e.message || e).substring(0, 200);
      }
      total += n;
      filas.push([p.nombre, b, n, nota]);
    });

    const enHoja = contarFilasPorDia_(ss.getSheetByName(p.pestana), tz, desde);
    const dias = {};
    Object.keys(porDia).forEach(function (d) { dias[d] = 1; });
    Object.keys(enHoja).forEach(function (d) { dias[d] = 1; });
    Object.keys(dias).sort().forEach(function (d) {
      resumen.push([p.nombre, d, porDia[d] || 0, enHoja[d] || 0, (porDia[d] || 0) - (enHoja[d] || 0)]);
    });
    filas.push([p.nombre, 'TOTAL', total, '']);
  });

  const nombre = 'Cobertura_Portales';
  const hoja = ss.getSheetByName(nombre) || ss.insertSheet(nombre);
  hoja.clear();
  hoja.getRange(1, 1).setValue('Cobertura de portales vía Gmail API · ' + Utilities.formatDate(new Date(), tz, 'dd/MM/yyyy HH:mm') + ' · últimos ' + COB.DIAS + ' días · buzones: ' + buzones.join(', '));
  hoja.getRange(3, 1, filas.length, 4).setValues(filas);
  const r0 = 3 + filas.length + 1;
  hoja.getRange(r0, 1, resumen.length, 5).setValues(resumen);
  hoja.getRange(3, 1, 1, 4).setFontWeight('bold');
  hoja.getRange(r0, 1, 1, 5).setFontWeight('bold');
  Logger.log('Cobertura lista. Revisar la pestaña ' + nombre + '. Filas por portal/buzón: ' + JSON.stringify(filas));
}

/** Cuenta filas por día (columna A) desde la fecha dada. Acepta fechas reales o texto d/m/aaaa. */
function contarFilasPorDia_(hoja, tz, desde) {
  const out = {};
  if (!hoja || hoja.getLastRow() < 2) return out;
  hoja.getRange(2, 1, hoja.getLastRow() - 1, 1).getValues().forEach(function (f) {
    let d = f[0];
    if (!(d instanceof Date)) {
      const m = String(d).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (!m) return;
      d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    }
    if (d < desde) return;
    const k = Utilities.formatDate(d, tz, 'yyyy-MM-dd');
    out[k] = (out[k] || 0) + 1;
  });
  return out;
}
