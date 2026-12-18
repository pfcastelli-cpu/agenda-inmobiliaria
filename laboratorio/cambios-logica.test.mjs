import test from 'node:test';
import assert from 'node:assert/strict';
import { semaforo, puedeAvisar, siguientePaso, resumenCambio, portalesPendientes } from '../aplicacion/js/cambios-publicacion-logica.js';

const ahora = new Date('2026-12-18T12:00:00Z');
const en = (min) => new Date(ahora.getTime() + min * 60000).toISOString();

test('semáforo: verde, amarillo en la última hora, rojo vencido y sin semáforo si está cerrada', () => {
  assert.equal(semaforo({ estado: 'por_validar', vence_en: en(180) }, ahora), 'verde');
  assert.equal(semaforo({ estado: 'por_validar', vence_en: en(30) }, ahora), 'amarillo');
  assert.equal(semaforo({ estado: 'aprobada', vence_en: en(-1) }, ahora), 'rojo');
  assert.equal(semaforo({ estado: 'notificada', vence_en: en(-500) }, ahora), null);
  assert.equal(semaforo({ estado: 'rechazada', vence_en: en(-500) }, ahora), null);
});

test('no se avisa al propietario con portales pendientes, sin correo o ya avisado', () => {
  const ok = [{ portal: 'fincaraiz', estado: 'verificado' }, { portal: 'metrocuadrado', estado: 'no_aplica' }];
  const base = { estado: 'verificada', notificar_a: 'a@b.co', propietario_avisado_en: null };
  assert.equal(puedeAvisar(base, ok), true);
  assert.equal(puedeAvisar(base, [...ok, { portal: 'ciencuadras', estado: 'desactualizado' }]), false);
  assert.equal(puedeAvisar({ ...base, notificar_a: null }, ok), false);
  assert.equal(puedeAvisar({ ...base, propietario_avisado_en: en(-5) }, ok), false);
  assert.equal(puedeAvisar({ ...base, estado: 'esperando_portales' }, ok), false);
  assert.equal(puedeAvisar(base, []), false);
  assert.equal(puedeAvisar(base, [{ portal: 'fincaraiz', estado: 'no_aplica' }, { portal: 'metrocuadrado', estado: 'no_aplica' }]), false); // sin ningún anuncio verificado
});

test('qué sigue cuenta los portales que faltan', () => {
  const portales = [{ estado: 'verificado' }, { estado: 'pendiente' }, { estado: 'error' }];
  assert.equal(portalesPendientes(portales).length, 2);
  assert.match(siguientePaso({ estado: 'esperando_portales' }, portales), /Faltan 2 portales/);
  assert.match(siguientePaso({ estado: 'esperando_portales' }, [{ estado: 'pendiente' }]), /Faltan 1 portal por/);
  assert.match(siguientePaso({ estado: 'error', error: 'SEDI no responde' }, []), /SEDI no responde/);
});

test('resumen del cambio', () => {
  assert.equal(resumenCambio({ tipo_cambio: 'caracteristicas', cambios: { habitaciones: { antes: 1, despues: 2 } } }), 'habitaciones: 1 → 2');
  assert.match(resumenCambio({ tipo_cambio: 'descripcion', cambios: {}, texto_agregar: 'Cerca de parques' }), /Agregar a la descripción: «Cerca de parques»/);
  assert.equal(resumenCambio({ tipo_cambio: 'fotos', cambios: {} }), 'Fotos');
});
