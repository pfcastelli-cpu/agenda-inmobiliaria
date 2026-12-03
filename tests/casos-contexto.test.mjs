// Casos: qué se sabe por los correos (terminaciones), fechas de asamblea y qué va a Sedi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evidenciaTerminacion, balonConEvidencia, resumenEvidencia } from '../aplicacion/js/casos-evidencia.js';
import { segundaConvocatoria, proximaCitacion, ultimaFechaAsamblea, correosDeAsamblea, clavesEdificio } from '../aplicacion/js/casos-asamblea.js';
import { agruparSedi } from '../aplicacion/js/casos-sedi-correos.js';

const caso = { tipo: 'terminacion', estado: 'aviso_recibido', contrato_ref: 'CT-1', datos: { n_inmueble: '10', fecha_aviso: '2026-11-03' } };
const contactos = new Map([['10', { propietario: ['dueno@x.co'], arrendatario: ['inq@x.co'] }]]);
const correo = (o) => ({ inmueble_cod: '10', contrato_ref: 'CT-1', categoria: 'TERMINACION', direccion: 'saliente', fecha: '2026-11-04T15:00:00Z', ...o });

test('terminación: reconoce a quién se le escribió y no cuenta lo anterior al aviso ni otros temas', () => {
  const e = evidenciaTerminacion(caso, [correo({ para: 'Dueño <dueno@x.co>' }), correo({ para: 'inq@x.co', fecha: '2026-09-01T10:00:00Z' }), correo({ para: 'inq@x.co', categoria: 'PAGO' })], contactos);
  assert.ok(e.propietario);
  assert.equal(e.arrendatario, null);
  assert.equal(e.total, 1);
  assert.match(resumenEvidencia(e), /Arrendatario: no encontramos/);
});

test('terminación: un correo entrante sin respuesta posterior queda señalado; el cierre no se toca', () => {
  const e = evidenciaTerminacion(caso, [correo({ para: 'dueno@x.co' }), correo({ direccion: 'entrante', fecha: '2026-11-10T10:00:00Z' })], contactos);
  assert.ok(e.sinResponder);
  const base = { quien: 'nosotros', titulo: 'x', resumen: 'Falta enviar la propuesta' };
  assert.match(balonConEvidencia(base, caso, e).resumen, /no vemos respuesta/);
  const cerrado = { quien: 'nadie' };
  assert.equal(balonConEvidencia(cerrado, caso, e), cerrado);
});

const asamblea = { copropiedad: 'Edificio Cavipetrol P.H.', datos: { fecha_asamblea: '2026-11-28', hora: '09:00', nota: '2.ª convocatoria 2/12 18:00' } };

test('asamblea: la segunda convocatoria de la nota cuenta y es la próxima', () => {
  assert.deepEqual(segundaConvocatoria(asamblea), { fecha: '2026-12-02', hora: '18:00' });
  assert.equal(proximaCitacion(asamblea, '2026-12-02').n, 2);
  assert.equal(ultimaFechaAsamblea(asamblea), '2026-12-02');
  assert.equal(segundaConvocatoria({ datos: { ...asamblea.datos, segunda_fecha: '' } }), null);
});

test('asamblea: liga los correos que nombran el edificio', () => {
  assert.deepEqual(clavesEdificio(asamblea), ['cavipetrol']);
  const r = correosDeAsamblea(asamblea, [
    { id: 1, categoria: 'ASAMBLEA', fecha: '2026-11-27', asunto: 'Poder asamblea CAVIPETROL', inmueble_cod: '518' },
    { id: 2, categoria: 'ASAMBLEA', fecha: '2026-11-27', asunto: 'Asamblea Torres del Parque', inmueble_cod: '9' },
  ], [{ cod: '253', direccion: 'AC 19 151 52 ED CAVIPETROL AP 306' }]);
  assert.deepEqual(r.correos.map((x) => x.id), [1]);
  assert.deepEqual(r.inmuebles, ['253']);
});

test('Sedi: solo temas que importan, del periodo y agrupados por inmueble y tema', () => {
  const ahora = Date.parse('2026-12-02T12:00:00Z');
  const c = (id, categoria, fecha, inmueble_cod = '10') => ({ id, categoria, fecha, inmueble_cod });
  const g = agruparSedi([c(1, 'REPARACION', '2026-11-30T00:00:00Z'), c(2, 'REPARACION', '2026-12-01T00:00:00Z'), c(3, 'PAGO', '2026-12-01T00:00:00Z'), c(4, 'ENTREGA', '2026-08-01T00:00:00Z'), c(5, 'PQR', '2026-12-01T00:00:00Z', null)], 30, ahora);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].correos.map((x) => x.id), [2, 1]);
});
