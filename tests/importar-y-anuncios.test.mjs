import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { contactoDeEvento, equipoDe, idsDeEvento } from '../aplicacion/js/importar-contacto.js';
import { portalDe, urlAnuncio, veredicto, revisarAnuncio } from '../supabase/functions/_shared/anuncios.ts';

const equipo = equipoDe(['info@empresa.example', 'asesor@gmail.com']);

test('importar: bloque de reserva con HTML, sin tomar el celular del asesor', () => {
  const descripcion = '📍 Dirección: Calle 1 # 2-3<br>👨‍💼 Asesor: Persona Equipo 📞 3001112222<br><a href="https://wa.me/573009998888">WhatsApp</a><br><b>Booked by</b><br>Cliente Inventado<br><a href="mailto:cliente@example.com">cliente@example.com</a><br>+57 311 222 3344<br>Código inmueble<br>456<br>#CorreoEnviado';
  const c = contactoDeEvento({ descripcion, correos: ['info@empresa.example'] }, equipo);
  assert.deepEqual(c, { nombre: 'Cliente Inventado', email: 'cliente@example.com', telefono: '+573112223344', inmueble: 456, direccion: 'Calle 1 # 2-3' });
});
test('importar: sin bloque usa el único invitado externo y nunca adivina', () => {
  const uno = contactoDeEvento({ descripcion: 'Asesor: X 📞 300 111 2222\nCel cliente 320 555 6677', correos: ['info@empresa.example', 'otro@empresa.example', 'asesor@gmail.com', 'cli@example.com', 'x@group.calendar.google.com'] }, equipo);
  assert.equal(uno.email, 'cli@example.com');
  assert.equal(uno.telefono, '3205556677');
  assert.equal(contactoDeEvento({ correos: ['a@example.com', 'b@example.com'] }, equipo).email, '');
  assert.equal(contactoDeEvento({ descripcion: 'Reunión interna' }, equipo).telefono, '');
});
test('importar: reconoce lo que ya entró por cualquiera de las dos vías', () => {
  assert.deepEqual(idsDeEvento('abc@google.com'), ['ics:abc@google.com', 'abc@google.com']);
});

test('script de Google Calendar: mueve y cancela solo lo importado, futuro y dentro de la ventana', () => {
  const dia = (n) => new Date(Date.now() + n * 86400000);
  const f = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Bogota' }).format(d);
  const ev = (id, d) => {
    const ini = new Date(f(d) + 'T10:00:00-05:00');
    return { getId: () => id, getStartTime: () => ini, getEndTime: () => new Date(+ini + 3600000), getTitle: () => '', getLocation: () => '', getDescription: () => 'Booked by\nC\nc@example.com\n3112223344' };
  };
  const guardada = (id, d, extra) => ({ id, evento_calendar_id: id, estado: 'confirmada', fecha: f(d), hora_inicio: '10:00:00', hora_fin: '11:00:00', notas: 'Importada de Google Calendar (Bogotá)', ...extra });
  const base = [guardada('igual', dia(3)), guardada('movida', dia(4)), guardada('borrada', dia(5)), guardada('pasada', dia(-5)), guardada('lejana', dia(200)),
    guardada('propia', dia(5), { notas: '' }), guardada('ics:z', dia(5)), guardada('ics:yaestaba', dia(6))];
  const eventos = [ev('igual', dia(3)), ev('movida', dia(8)), ev('nueva', dia(9)), ev('yaestaba', dia(6))];
  const cambios = [];
  const ctx = vm.createContext({
    Logger: { log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ({ SUPABASE_URL: 'https://x', SUPABASE_SERVICE_KEY: 'k', EMPRESA_ID: 'e' })[k] || null }) },
    Utilities: {
      formatDate: (d, _t, fmt) => {
        const s = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'medium' }).format(d);
        return fmt === 'yyyy-MM-dd' ? s.slice(0, 10) : s.slice(11, 19);
      },
    },
    CalendarApp: { getCalendarById: (id) => ({ getEvents: () => (id.startsWith('c_7f') ? eventos : []) }) },
    UrlFetchApp: {
      fetch: (url, o) => {
        if (o.method !== 'get') cambios.push([o.method, url.split('/rest/v1/')[1], JSON.parse(o.payload)]);
        const datos = o.method === 'get' && url.includes('agenda_citas') ? base : [];
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(datos) };
      },
    },
  });
  vm.runInContext(readFileSync(new URL('../sincronizacion/importar-calendar-y-bot.gs', import.meta.url), 'utf8') + '\nimportarCitasAAgenda();', ctx);
  const altas = cambios.filter((c) => c[0] === 'post').flatMap((c) => c[2]);
  assert.deepEqual(altas.map((c) => [c.evento_calendar_id, c.cliente_email, c.cliente_telefono]), [['nueva', 'c@example.com', '3112223344']]);
  const parches = Object.fromEntries(cambios.filter((c) => c[0] === 'patch').map((c) => [c[1].split('id=eq.')[1], c[2]]));
  assert.deepEqual(Object.keys(parches).sort(), ['borrada', 'movida']);
  assert.equal(parches.borrada.estado, 'cancelada');
  assert.equal(parches.movida.fecha, f(dia(8)));
});

test('anuncios: solo los portales, y se arma el enlace desde el código', () => {
  for (const malo of ['http://localhost/x', 'https://fincaraiz.com.co.evil.example/1', 'https://u@www.fincaraiz.com.co/1', 'https://www.fincaraiz.com.co:8080/1', 'javascript:1']) assert.equal(portalDe(malo), '');
  assert.match(urlAnuncio('fincaraiz', '194677462'), /fincaraiz\.com\.co.*\/194677462$/);
  assert.equal(urlAnuncio('fincaraiz', 'a1b2-guid'), '');
  assert.equal(urlAnuncio('fincaraiz', '', 'https://evil.example/1'), '');
});
test('anuncios: retirado solo con señal clara; la duda queda sin comprobar', () => {
  const mc = (t) => veredicto('metrocuadrado', '507-M1111111', 200, 'https://www.metrocuadrado.com/inmueble/x/507-M1111111', `<title>${t}</title>`);
  assert.equal(mc('Error 404 - Detalle - 507-M1111111'), 'retirado');
  assert.equal(mc('Arriendo de Apartamento - 507-M1111111'), 'publicado');
  assert.equal(mc('Verifica que eres humano'), 'sin_comprobar');
  const fr = (u, s = 200) => veredicto('fincaraiz', '194525899', s, u, '');
  assert.equal(fr('https://www.fincaraiz.com.co/arriendo/apartamentos?addeletedid=194525899'), 'retirado');
  assert.equal(fr('https://www.fincaraiz.com.co/apartamento-en-arriendo-en-x/194525899'), 'publicado');
  assert.equal(fr('https://www.fincaraiz.com.co/', 403), 'sin_comprobar');
});
test('anuncios: una redirección fuera del portal no se sigue', async () => {
  const pedidos = [];
  const pedir = async (u) => { pedidos.push(u); return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }); };
  assert.equal(await revisarAnuncio('fincaraiz', '194525899', '', pedir), 'sin_comprobar');
  assert.equal(pedidos.length, 1);
});

test('anuncios de Ciencuadras: título «Inmueble en…» publicado; página genérica dos veces, retirado', async () => {
  const url = 'https://www.ciencuadras.com/inmueble/apartamento-en-arriendo-en-x-bogota-3957454';
  const cc = (t, u = url) => veredicto('ciencuadras', '3957454', 200, u, `<title>${t}</title>`);
  assert.equal(cc('Inmueble en Arriendo, Apartamento en X'), 'publicado');
  assert.equal(cc('Ciencuadras'), 'retirado');
  assert.equal(cc('Just a moment...'), 'sin_comprobar');
  assert.equal(cc('Ciencuadras', 'https://www.ciencuadras.com/arriendo'), 'sin_comprobar');
  const paginas = ['Ciencuadras', 'Inmueble en Arriendo'];
  const pedir = async () => new Response(`<title>${paginas.shift()}</title>`);
  assert.equal(await revisarAnuncio('ciencuadras', '155650-700', url, pedir), 'publicado');
  assert.equal(await revisarAnuncio('ciencuadras', '155650-700', '', pedir), 'sin_comprobar');
});

const lector = (fetch = () => { throw new Error('sin red'); }) => {
  const ctx = vm.createContext({
    UrlFetchApp: { fetch },
    Utilities: {
      base64DecodeWebSafe: (d) => d, newBlob: (d) => ({ getDataAsString: () => d }),
      computeDigest: () => [1, 2], DigestAlgorithm: {},
    },
  });
  vm.runInContext(readFileSync(new URL('../sincronizacion/lector-leads-gmail.gs', import.meta.url), 'utf8'), ctx);
  return ctx;
};
const correo = (partes) => ({ internalDate: '0', payload: { parts: Object.entries(partes).map(([mimeType, data]) => ({ mimeType, body: { data } })) } });
const SEGUIMIENTO = 'https://u1.ct.sendgrid.net/ls/click?upn=abc-2F&x=1';
const DESTINO = 'https://www.ciencuadras.com/inmueble/oficina-en-arriendo-en-x-bogota-3224371';

test('lector Ciencuadras: toma el enlace del código y lo cambia por la dirección del anuncio', () => {
  const pedidos = [];
  const ctx = lector((u, o) => { pedidos.push([u, o.followRedirects]); return { getHeaders: () => ({ Location: DESTINO + '?utm=1' }) }; });
  const html = `<a href="https://u1.ct.sendgrid.net/ls/click?upn=logo">logo</a><table><tr><td>Nombre:</td><td>Persona</td></tr><tr><td>Correo:</td><td>p@example.com</td></tr><tr><td>Tel&eacute;fono:</td><td>3001112222</td></tr><tr><td>C&oacute;digo del inmueble:</td><td><a href="${SEGUIMIENTO.replace('&', '&amp;')}"><b>155650-399</b></a></td></tr></table>`;
  const lead = ctx.extraerLeadCiencuadras_(correo({ 'text/html': html }));
  assert.equal(lead.enlace_seguimiento, SEGUIMIENTO);
  ctx.prepararLead_(lead);
  assert.equal(lead.url_portal, DESTINO);
  assert.equal('enlace_seguimiento' in lead, false);
  assert.deepEqual(pedidos, [[SEGUIMIENTO, false]]);
  assert.equal(ctx.enlaceDelCodigoCC_(`Código del inmueble:  155650-399 \n<${SEGUIMIENTO}>`, '155650-399'), SEGUIMIENTO);
  assert.equal(ctx.anuncioCiencuadras_('https://evil.example/ls/click?x'), '');
  assert.equal(pedidos.length, 1);
  assert.equal(lector(() => ({ getHeaders: () => ({ Location: 'https://evil.example/inmueble/a-1234567' }) })).anuncioCiencuadras_(SEGUIMIENTO), '');
});

test('lector Fincaraíz: saca la dirección del anuncio de dentro del enlace de seguimiento', () => {
  const html = 'nombre <b>Persona</b> 3001112222 <a href="https://x.awstrack.me/L0/https:%2F%2Fwww.fincaraiz.com.co%3Futm=1/1/a">logo</a> número de referencia <b><a href="https://x.awstrack.me/L0/https:%2F%2Fwww.fincaraiz.com.co%2Fapartamento-en-arriendo-en-chico-norte-bogota%2F193395958/1/b">193395958</a></b>';
  const { lead } = lector().extraerLeadFincaRaiz_(correo({ 'text/html': html }));
  assert.equal(lead.codigo_portal, '193395958');
  assert.equal(lead.url_portal, 'https://www.fincaraiz.com.co/apartamento-en-arriendo-en-chico-norte-bogota/193395958');
});
