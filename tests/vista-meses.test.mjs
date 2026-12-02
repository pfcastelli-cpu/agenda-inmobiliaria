// Prueba de la lógica pura de la vista por meses. Ejecutar: node --test tests/vista-meses.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { agruparPorMes, filtrarItems, diasEntre, fechaLarga, numeroDeTexto } from '../aplicacion/js/vista-meses.js';

const HOY = '2026-11-30';
const f = (id, fecha, extra = {}) => ({ id, fecha, abierto: true, inm: 100 + id, txt: `item ${id}`, ...extra });
const ctx = { getCiudad: (x) => (x.id % 2 ? 'Bogotá' : 'Medellín'), getFecha: (x) => x.fecha, getInmueble: (x) => x.inm, getTexto: (x) => x.txt, abierto: (x) => x.abierto, hoy: HOY };
const vacio = { mes: '', anio: '', ciudad: '', inmueble: '', inmuebleLibre: '', texto: '' };

test('orden: vencidos, mes actual, siguientes, historial, sin fecha', () => {
  const items = [f(1, '2027-01-10'), f(2, '2026-12-05'), f(3, '2026-10-20'), f(4, '2026-11-12'), f(5, null), f(6, '2026-09-01', { abierto: false }), f(7, '2026-09-15')];
  const g = agruparPorMes(items, ctx.getFecha, HOY, ctx.abierto);
  assert.deepEqual(g.map((x) => `${x.clave}:${x.tipo}`), ['2026-09:vencido', '2026-10:vencido', '2026-11:actual', '2026-12:futuro', '2027-01:futuro', 'sin-fecha:sin_fecha']);
});

test('un mes pasado totalmente resuelto es historial, va después de lo próximo', () => {
  const g = agruparPorMes([f(1, '2026-08-01', { abierto: false }), f(2, '2026-12-01')], ctx.getFecha, HOY, ctx.abierto);
  assert.deepEqual(g.map((x) => x.tipo), ['futuro', 'pasado']);
});

test('dentro del mes se ordena por fecha', () => {
  const g = agruparPorMes([f(1, '2026-12-20'), f(2, '2026-12-02')], ctx.getFecha, HOY, ctx.abierto);
  assert.deepEqual(g[0].items.map((x) => x.id), [2, 1]);
});

test('filtros: mes, año, vencidos, inmueble y texto sin tildes', () => {
  const items = [f(1, '2026-12-05', { txt: 'Terminación Torres de la Cien' }), f(2, '2027-12-05'), f(3, '2026-10-02'), f(4, null)];
  const n = (filtro) => filtrarItems(items, { ...vacio, ...filtro }, ctx).map((x) => x.id);
  assert.deepEqual(n({ mes: '12' }), [1, 2]);
  assert.deepEqual(n({ mes: '12', anio: '2026' }), [1]);
  assert.deepEqual(n({ mes: 'vencidos' }), [3]);
  assert.deepEqual(n({ mes: 'sin-fecha' }), [4]);
  assert.deepEqual(n({ inmueble: '101' }), [1]);
  assert.deepEqual(n({ ciudad: 'Medellín' }), [2, 4]);
  assert.deepEqual(n({ inmuebleLibre: '10' }), [1, 2, 3, 4]);
  assert.deepEqual(n({ texto: 'terminacion torres' }), [1]);
});

test('fechas sin correrse por zona horaria', () => {
  assert.equal(diasEntre('2026-11-30', '2026-12-02'), 2);
  assert.equal(diasEntre('2026-12-02', '2026-11-30'), -2);
  assert.equal(fechaLarga('2026-12-01'), 'martes 1 de diciembre');
  assert.equal(numeroDeTexto('391 · Cra 7 #12-30'), '391');
});
