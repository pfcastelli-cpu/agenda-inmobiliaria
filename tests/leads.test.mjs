import test from 'node:test';
import assert from 'node:assert/strict';
import { agruparErrores, sugerirInmuebles, urlSegura, telefonoWa } from '../aplicacion/js/leads-datos.js';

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
