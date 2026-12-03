import { test } from 'node:test';
import assert from 'node:assert/strict';
import { polizaDeTarifa, fechaDeReporte } from '../aplicacion/js/casos-mantenimiento.js';
import { fechaClave } from '../aplicacion/js/casos-panorama.js';

test('la póliza de hogar sale de la tarifa de comisión', () => {
  for (const t of ['COMISIÓN PREMIUM (10%)', 'COMISIÓN BLACK (11,9%)', 'COMISIÓN PLATINO (11%)', 'COMISIÓN PLATINUM (10,9%)']) assert.equal(polizaDeTarifa(t).tiene, true, t);
  assert.deepEqual(polizaDeTarifa('COMISIÓN ESTANDAR (8%)'), { sabe: true, tiene: false, tarifa: 'COMISIÓN ESTANDAR (8%)' });
  assert.equal(polizaDeTarifa('').sabe, false);
});

test('una reparación nacida de correos toma la fecha del primer correo', () => {
  const c = { tipo: 'mantenimiento', datos: { correos_origen: ['b', 'a'] } };
  const f = fechaDeReporte(c, [{ id: 'a', fecha: '2026-10-05T10:00:00Z' }, { id: 'b', fecha: '2026-11-01T10:00:00Z' }, { id: 'z', fecha: '2026-01-01' }]);
  assert.equal(f, '2026-10-05');
  assert.equal(fechaClave({ ...c, fechaReporte: f }), '2026-10-05');
  assert.equal(fechaClave({ ...c, fechaReporte: f, datos: { inicio_obra: '2026-11-21' } }), '2026-11-21');
});

test('un caso de Sedi sin correo usa como referencia el último correo de reparación del inmueble', async () => {
  const { fechaPistaCorreos } = await import('../aplicacion/js/casos-mantenimiento.js');
  const c = { tipo: 'mantenimiento', datos: { n_inmueble: 309 } };
  const correos = [{ categoria: 'REPARACION', inmueble_cod: '309', fecha: '2026-10-01T00:00:00Z' }, { categoria: 'REPARACION', inmueble_cod: '309', fecha: '2026-11-20T00:00:00Z' }, { categoria: 'PAGO', inmueble_cod: '309', fecha: '2026-12-01' }, { categoria: 'REPARACION', inmueble_cod: '10', fecha: '2026-12-02' }];
  assert.equal(fechaPistaCorreos(c, correos), '2026-11-20');
  assert.equal(fechaPistaCorreos({ datos: {} }, correos), '');
  assert.equal(fechaClave({ ...c, fechaPista: '2026-11-20' }), '2026-11-20');
});
