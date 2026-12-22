// node --test tests/avisos-cita.test.mjs (Node 24)
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatearHora, horaDeResumen, reloj, tocaAsesor, ventanaVisitante } from '../supabase/functions/_shared/avisos-cita-logica.ts';

const bogota = (s) => Date.parse(s + '-05:00');
const cita = (confirmado = false) => ({ fecha: '2026-12-23', hora_inicio: '10:00:00', confirmado });

test('cliente y arrendatario: 2 h y 1 h antes', () => {
  assert.equal(ventanaVisitante(cita(), bogota('2026-12-23T08:00:00')), '2h');
  assert.equal(ventanaVisitante(cita(), bogota('2026-12-23T09:05:00')), '1h');
  assert.equal(ventanaVisitante(cita(), bogota('2026-12-23T09:55:00')), null);
  assert.equal(ventanaVisitante(cita(), bogota('2026-12-23T07:00:00')), null);
});
test('día anterior solo si ya confirmó (si no, lo manda el recordatorio de confirmación)', () => {
  assert.equal(ventanaVisitante(cita(true), bogota('2026-12-22T11:00:00')), 'dia');
  assert.equal(ventanaVisitante(cita(false), bogota('2026-12-22T11:00:00')), null);
  assert.equal(ventanaVisitante(cita(true), bogota('2026-12-22T23:00:00')), null);
});
test('asesor: solo una hora antes; resumen al final del día', () => {
  assert.equal(tocaAsesor('2026-12-23', '10:00', bogota('2026-12-23T09:00:00')), true);
  assert.equal(tocaAsesor('2026-12-23', '10:00', bogota('2026-12-23T08:00:00')), false);
  assert.equal(horaDeResumen(bogota('2026-12-22T18:01:00')), true);
  assert.equal(horaDeResumen(bogota('2026-12-22T12:00:00')), false);
  assert.equal(reloj(bogota('2026-12-31T20:00:00')).manana, '2027-01-01');
  assert.equal(formatearHora('12:05:00'), '12:05 p. m.');
});
