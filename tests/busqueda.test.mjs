import test from 'node:test';
import assert from 'node:assert/strict';
import { coincide, paraEnviar, tocaEnviar, resumenBusqueda } from '../supabase/functions/_shared/busqueda.ts';

const inm = (n, extra) => ({ numero_inmueble: n, disponible: true, tipo_oferta: 'Arriendo', tipo_inmueble: 'APARTAMENTO', ciudad: 'Bogotá, D.C.', localidad: 'USAQUÉN', barrio: 'CEDRITOS', habitaciones: 2, parqueaderos: 1, valor_canon: 3000000, ...extra });
const b = { operacion: 'arriendo', ciudad: 'Bogotá, D.C.', tipo: 'APARTAMENTO', localidades: ['Usaquén'], presupuesto: 3000000, habitaciones: 2, parqueadero: true };

test('búsqueda: solo lo que de verdad coincide', () => {
  assert.equal(coincide(b, inm(1)), true);
  assert.equal(coincide(b, inm(1, { valor_canon: 3150000 })), true);
  for (const no of [{ disponible: false }, { tipo_oferta: 'Venta' }, { ciudad: 'Barranquilla' }, { valor_canon: 3200000 }, { valor_canon: 0 }, { habitaciones: 1 }, { parqueaderos: 0 }, { localidad: 'SUBA' }]) assert.equal(coincide(b, inm(1, no)), false, JSON.stringify(no));
  assert.equal(coincide({ ...b, barrio: 'cedritos' }, inm(1, { localidad: 'SUBA' })), true);
  assert.equal(coincide({}, inm(1)), false);
});
test('búsqueda: no repite lo enviado y ofrece máximo cuatro', () => {
  const lista = [1, 2, 3, 4, 5, 6].map((n) => inm(n, { valor_canon: 3000000 - n }));
  assert.deepEqual(paraEnviar(b, lista, [6, 5]).map((i) => i.numero_inmueble), [4, 3, 2, 1]);
  assert.deepEqual(paraEnviar(b, lista, [1, 2, 3, 4, 5, 6]), []);
});
test('búsqueda: respeta baja, vigencia de un año y la frecuencia', () => {
  const ahora = Date.parse('2026-12-10T12:00:00Z');
  const a = { aceptado_en: '2026-12-01T00:00:00Z', frecuencia: 'inmediata' };
  assert.equal(tocaEnviar(a, ahora), true);
  assert.equal(tocaEnviar({ ...a, baja_en: '2026-12-02T00:00:00Z' }, ahora), false);
  assert.equal(tocaEnviar({ ...a, aceptado_en: '2025-11-01T00:00:00Z' }, ahora), false);
  assert.equal(tocaEnviar({ ...a, ultimo_envio_en: '2026-12-10T02:00:00Z' }, ahora), false);
  assert.equal(tocaEnviar({ ...a, ultimo_envio_en: '2026-12-09T12:00:00Z' }, ahora), true);
  assert.equal(tocaEnviar({ ...a, frecuencia: 'semanal', ultimo_envio_en: '2026-12-05T12:00:00Z' }, ahora), false);
  assert.match(resumenBusqueda(b), /APARTAMENTO · en arriendo · Bogotá.*hasta \$3\.000\.000 · 2 o más habitaciones · con parqueadero/);
});
