import test from 'node:test';
import assert from 'node:assert/strict';
import { detectarMolestia, motivoMolestia, PREFIJO_MOLESTIA } from '../supabase/functions/_shared/wa-molestia.ts';

test('nadie me responde: frases del caso real y parecidas', () => {
  for (const t of ['Le he escrito al asesor 4 veces y me está ignorando. me puedes ayudar?', 'Esa persona no me responde',
    'Ya le he escrito muchas veces y no me responde. En esos horarios', 'Nadie me contesta', 'No me han llamado todavía',
    'Sigo esperando la respuesta', 'llevo dos días esperando', 'El asesor no llegó a la cita', 'Me dejaron plantada', '¿Por qué no contestan?']) {
    assert.equal(detectarMolestia(t), 'sin_respuesta', t);
  }
});
test('molestia expresa', () => {
  for (const t of ['Estoy muy molesto', 'Qué falta de respeto', 'Pésimo servicio', 'Quiero poner una queja', 'La atención es pésima', 'Son muy poco serios']) {
    assert.equal(detectarMolestia(t), 'molestia', t);
  }
});
test('mensajes normales o corteses no se marcan', () => {
  for (const t of ['Disculpe la molestia, ¿sigue disponible?', 'Perdón por molestar tan tarde', 'Hola, quiero más información',
    'Ya vi la dirección y no me sirve', 'Necesito arrendar hoy o max mañana', 'No voy porque ya conseguí. Gracias', 'Quedo esperando su respuesta, gracias',
    'Listo, ya le escribo a Luis, gracias', '¿El conjunto tiene quejas de ruido?', '', null]) {
    assert.equal(detectarMolestia(t), null, String(t));
  }
});
test('motivo: siempre con el prefijo y recortado', () => {
  const m = motivoMolestia('sin_respuesta', 'x'.repeat(500));
  assert.ok(m.startsWith(PREFIJO_MOLESTIA) && m.length < 200);
});

import { destinosMolestia, esComercial } from '../supabase/functions/_shared/wa-molestia.ts';
const contactos = {
  correo_solicitudes: 'solicitudes@patrimonios.co',
  correo_asesores: 'asesor1@patrimonios.co, asesorbqa@patrimonios.co, publicidad@patrimonios.co',
  correos_comerciales: [
    { correo: 'asesor1@patrimonios.co', ciudades: ['Bogotá', 'Chía', 'La Calera'] },
    { correo: 'asesorbqa@patrimonios.co', ciudades: ['Barranquilla', 'Soledad', 'Puerto Colombia'] },
    { correo: 'publicidad@patrimonios.co', ciudades: ['Medellín'] },
  ],
};
test('destino: comercial va al correo de su ciudad', () => {
  const base = { contactos, perfiles: ['interesado_arriendo'], mensaje: 'Nadie me responde' };
  assert.deepEqual(destinosMolestia({ ...base, ciudad: 'Bogotá' }), ['asesor1@patrimonios.co']);
  assert.deepEqual(destinosMolestia({ ...base, ciudad: 'Medellín' }), ['publicidad@patrimonios.co']);
  assert.deepEqual(destinosMolestia({ ...base, ciudad: 'Soledad' }), ['asesorbqa@patrimonios.co']);
  assert.equal(destinosMolestia({ ...base, ciudad: null }).length, 3);
});
test('destino: arriendo vigente, locativas o sin clasificar van a solicitudes', () => {
  const sol = ['solicitudes@patrimonios.co'];
  assert.deepEqual(destinosMolestia({ contactos, perfiles: ['arrendatario'], ciudad: 'Bogotá' }), sol);
  assert.deepEqual(destinosMolestia({ contactos, perfiles: ['interesado_arriendo'], temaClave: 'locativas', ciudad: 'Bogotá' }), sol);
  assert.deepEqual(destinosMolestia({ contactos, perfiles: ['interesado_arriendo'], mensaje: 'Pésimo servicio, nadie arregla la filtración', ciudad: 'Bogotá' }), sol);
  assert.deepEqual(destinosMolestia({ contactos, perfiles: [], ciudad: 'Bogotá' }), sol);
  assert.equal(esComercial({ perfiles: ['propietario'] }), false);
});
