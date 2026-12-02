import test from 'node:test';
import assert from 'node:assert/strict';
import { agruparErrores, sugerirInmuebles, pistasDelLead, resumenPistas, urlSegura, telefonoWa } from '../aplicacion/js/leads-datos.js';

const inm = (n, extra) => ({ id: 'i' + n, numero_inmueble: n, tipo_oferta: 'Arriendo', tipo_inmueble: 'Apartamento', ciudad: 'Bogotá', barrio: 'Cedritos', habitaciones: 3, valor_canon: 2500000, disponible: true, ...extra });

test('errores: un renglón por anuncio, con personas distintas y sin los leads correctos', () => {
  const base = { portal: 'fincaraiz', codigo_portal: 'X1', estado: 'sin_inmueble', recibido_en: '2026-12-01', url_portal: 'javascript:alert(1)' };
  const g = agruparErrores([{ ...base, id: 1, email_norm: 'a' }, { ...base, id: 2, email_norm: 'a', url_portal: 'https://x.co/1' }, { ...base, id: 3, estado: 'nuevo' }]);
  assert.equal(g.length, 1); assert.equal(g[0].total, 2); assert.equal(g[0].personas, 1); assert.equal(g[0].url, 'https://x.co/1');
});
test('sugerencias: nunca ofrece el mismo, ni no disponibles, ni otra operación o ciudad', () => {
  const lista = [inm(1, { disponible: false }), inm(2), inm(3, { tipo_oferta: 'Venta' }), inm(4, { ciudad: 'Medellín' }), inm(5, { barrio: 'Otro' }), inm(6, { disponible: false })];
  assert.deepEqual(sugerirInmuebles({ inmueble_id: 'i1' }, lista).map((i) => i.numero_inmueble), [2, 5]);
});
test('sugerencias sin inmueble identificado: usa la dirección del anuncio', () => {
  const lista = [inm(2), inm(3, { tipo_oferta: 'Venta' }), inm(4, { ciudad: 'Medellín', barrio: 'Laureles' })];
  const r = sugerirInmuebles({ url_portal: 'https://x.co/apartamento-en-arriendo-cedritos-bogota' }, lista);
  assert.deepEqual(r.map((i) => i.numero_inmueble), [2]);
});
test('enlaces y teléfonos', () => {
  assert.equal(urlSegura('data:text/html,x'), ''); assert.equal(urlSegura('https://x.co/a"b'), '');
  assert.equal(telefonoWa('300 123 4567'), '573001234567'); assert.equal(telefonoWa('123'), '');
});
test('anuncio retirado: usa habitaciones, baños y garajes del enlace y calcula el precio por la zona', () => {
  const x = (n, barrio, canon, extra) => inm(n, { barrio, localidad: 'Usaquén', ciudad: 'Bogotá, D.C.', valor_canon: canon, habitaciones: 2, banos: 3, parqueaderos: 1, ...extra });
  const lista = [x(1, 'Bella Suiza', 3200000, { disponible: false }), x(2, 'Chicó', 5000000), x(3, 'Cedritos', 3000000), x(4, 'Cedritos', 1400000, { habitaciones: 1, banos: 1, parqueaderos: 0 })];
  const lead = { url_portal: 'https://x.co/arriendo-apartamento-bogota-usaquen-bella-suiza-2-habitaciones-3-banos-1-garaje/1' };
  const p = pistasDelLead(lead, lista);
  assert.deepEqual([p.habitaciones, p.banos, p.garajes, p.valor, p.estimado], [2, 3, 1, 3200000, true]);
  assert.deepEqual(sugerirInmuebles(lead, lista).map((i) => i.numero_inmueble), [3, 2, 4]);
  assert.match(resumenPistas(p), /2 habitaciones, 3 baños, 1 garaje, alrededor de \$3\.200\.000 \(calculado por la zona\)/);
});

test('ciudad del lead y enlace de WhatsApp', async () => {
  const { ciudadDelLead, saludoLead, enlaceWhatsapp } = await import('../aplicacion/js/leads-datos.js');
  const inmuebles = [{ id: 'a', numero_inmueble: 1, ciudad: 'Bogotá, D.C.', tipo_oferta: 'Arriendo' }, { id: 'b', numero_inmueble: 2, ciudad: 'BARRANQUILLA', tipo_oferta: 'Arriendo' }];
  assert.equal(ciudadDelLead({ numero_inmueble: 1 }, inmuebles), 'Bogotá');
  assert.equal(ciudadDelLead({ inmueble_id: 'b' }, inmuebles), 'Barranquilla');
  assert.equal(ciudadDelLead({ url_portal: 'https://x.co/arriendo-apartamento-barranquilla-123' }, inmuebles), 'Barranquilla');
  assert.equal(ciudadDelLead({}, inmuebles), '');
  const saludo = saludoLead({ nombre: 'MARÍA GÓMEZ', numero_inmueble: 7, portal: 'fincaraiz' });
  assert.match(saludo, /^Hola María, .*inmueble Nº 7 en Fincaraíz/);
  assert.match(enlaceWhatsapp('300 111 2233', 'a b', false), /^https:\/\/web\.whatsapp\.com\/send\?phone=573001112233&text=a%20b$/);
  assert.match(enlaceWhatsapp('3001112233', 'a', true), /^https:\/\/wa\.me\/573001112233/);
  assert.equal(enlaceWhatsapp('123', 'a', false), '');
});

