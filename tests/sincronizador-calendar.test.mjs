// Prueba la lógica pura del sincronizador (sincronizacion/sincronizador-calendar.gs) sin Apps Script ni red.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const leer = f => fs.readFileSync(new URL('../sincronizacion/' + f, import.meta.url), 'utf8');
// Un solo script: las const de un archivo deben ser visibles en el otro, como en Apps Script.
const codigo = leer('puente-calendar.gs') + '\n' + leer('sincronizador-calendar.gs') +
  '\n;globalThis.__api = { decidir_, estadoDeCita_, estadoDeEvento_, tipoDeTexto_, tipoPermitido_, limpiarTexto_, queCambio_, canon_, MARCA_CANCELADA, MARCA_ORIGEN_, SIN_DESCRIPCION_ };';
const ctx = vm.createContext({ require: createRequire(import.meta.url), Logger: { log() {} } });
vm.runInContext(codigo, ctx);
const A = ctx.__api;

const cita = (o = {}) => ({ fecha: '2026-12-20', hora_inicio: '10:00:00', hora_fin: '11:00:00', estado: 'confirmada', inmueble_id: null, titulo: 'Inventario calle 100', notas: A.MARCA_ORIGEN_ + ' (Bogotá)\nLlevar formato', ...o });
const evento = (o = {}) => ({ fecha: '2026-12-20', hi: '10:00:00', hf: '11:00:00', titulo: 'Inventario calle 100', descripcion: 'Llevar formato', ...o });
const huellaDe = s => ctx.__api.canon_ && vm.runInContext('hash_', ctx)(A.canon_(s));

function caso(c, e, guardada, nacioCal = true) {
  const p = A.estadoDeCita_(c, nacioCal);
  const ev = A.estadoDeEvento_(e, p, nacioCal, !!c.inmueble_id);
  return { p, ev, d: A.decidir_(p, ev, guardada, nacioCal) };
}

test('igual en los dos lados: no hace nada', () => {
  assert.equal(caso(cita(), evento(), '').d.accion, 'nada');
});

test('solo cambió Calendar (hora): se aplica en la plataforma', () => {
  const base = caso(cita(), evento(), '');
  const r = caso(cita(), evento({ hi: '15:00:00', hf: '16:00:00' }), base.d.huella);
  assert.equal(r.d.accion, 'a_plataforma');
  assert.match(A.queCambio_(r.p, r.ev), /horario/);
});

test('solo cambió la plataforma: se aplica en Calendar', () => {
  const base = caso(cita(), evento(), '');
  const r = caso(cita({ hora_inicio: '14:00:00', hora_fin: '15:00:00' }), evento(), base.d.huella);
  assert.equal(r.d.accion, 'a_calendar');
});

test('cambiaron los dos: conflicto y manda la plataforma', () => {
  const base = caso(cita(), evento(), '');
  const r = caso(cita({ hora_inicio: '14:00:00', hora_fin: '15:00:00' }), evento({ hi: '16:00:00', hf: '17:00:00' }), base.d.huella);
  assert.equal(r.d.accion, 'conflicto');
  assert.equal(r.d.huella, A.estadoDeCita_ && vm.runInContext('hash_', ctx)(A.canon_(r.p)));
});

test('evento borrado en Calendar: cancela la cita', () => {
  const base = caso(cita(), evento(), '');
  const p = A.estadoDeCita_(cita(), true);
  const e = A.estadoDeEvento_(null, p, true, false);
  const d = A.decidir_(p, e, base.d.huella, true);
  assert.equal(d.accion, 'a_plataforma');
  assert.match(A.queCambio_(p, e), /cancelación/);
});

test('cancelada en la plataforma y evento intacto: se refleja en Calendar', () => {
  const base = caso(cita(), evento(), '');
  const r = caso(cita({ estado: 'cancelada' }), evento(), base.d.huella);
  assert.equal(r.d.accion, 'a_calendar');
});

test('evento marcado [CANCELADA...] cuenta como cancelado y el título no se compara con la marca', () => {
  const base = caso(cita({ estado: 'cancelada' }), evento({ titulo: A.MARCA_CANCELADA + 'Inventario calle 100' }), '');
  assert.equal(base.d.accion, 'nada');
});

test('título y descripción cambiados en Calendar viajan a la plataforma', () => {
  const base = caso(cita(), evento(), '');
  const t = caso(cita(), evento({ titulo: 'Inspección calle 100' }), base.d.huella);
  assert.equal(t.d.accion, 'a_plataforma');
  assert.match(A.queCambio_(t.p, t.ev), /título/);
  const d = caso(cita(), evento({ descripcion: '<p>Llevar formato y llaves</p>' }), base.d.huella);
  assert.equal(d.d.accion, 'a_plataforma');
  assert.match(A.queCambio_(d.p, d.ev), /descripción/);
});

test('cita antigua sin descripción guardada: no se compara la descripción (sin ruido)', () => {
  const vieja = cita({ notas: A.MARCA_ORIGEN_ + ' (Bogotá)' });
  const r = caso(vieja, evento({ descripcion: 'Texto que antes no se guardaba' }), '');
  assert.equal(r.p.usarDesc, false);
  assert.equal(r.d.accion, 'nada');
});

test('cita nueva importada sin descripción: queda sincronizable', () => {
  const nueva = cita({ notas: A.MARCA_ORIGEN_ + ' (Bogotá)\n' + A.SIN_DESCRIPCION_ });
  const r = caso(nueva, evento({ descripcion: '' }), '');
  assert.equal(r.p.usarDesc, true);
  assert.equal(r.d.accion, 'nada');
});

test('visita con inmueble: el título del evento no se compara', () => {
  const c = cita({ inmueble_id: 'x', titulo: '' });
  const r = caso(c, evento({ titulo: 'Visita 633 · Ana' }), '');
  assert.equal(r.d.accion, 'nada');
});

test('primera vez que se ve una diferencia: manda el lado donde nació', () => {
  assert.equal(caso(cita(), evento({ hi: '12:00:00', hf: '13:00:00' }), '', true).d.accion, 'a_plataforma');
  assert.equal(caso(cita({ titulo: '', notas: '' }), evento({ hi: '12:00:00', hf: '13:00:00' }), '', false).d.accion, 'a_calendar');
});

test('tipo de cita según el título', () => {
  assert.equal(A.tipoDeTexto_('Inventario apto 301'), 'inventario');
  assert.equal(A.tipoDeTexto_('INSPECCIÓN Torre 2'), 'inspeccion');
  assert.equal(A.tipoDeTexto_('Entrega de llaves'), 'entrega_inmueble');
  assert.equal(A.tipoDeTexto_('Almuerzo'), 'otro');
});

test('limpiar texto: quita HTML y recorta', () => {
  assert.equal(A.limpiarTexto_('<p>Hola&nbsp;mundo</p><br>  fin '), 'Hola mundo\nfin');
});

test('sin inmueble, la base solo admite algunos tipos: el resto pasa a «otro»', () => {
  assert.equal(A.tipoPermitido_('inspeccion', false), 'otro');
  assert.equal(A.tipoPermitido_('inventario', false), 'otro');
  assert.equal(A.tipoPermitido_('entrega_inmueble', false), 'otro');
  assert.equal(A.tipoPermitido_('fotografia', false), 'otro');
  assert.equal(A.tipoPermitido_('llaves', false), 'llaves');
  assert.equal(A.tipoPermitido_('inspeccion', true), 'inspeccion');
});
