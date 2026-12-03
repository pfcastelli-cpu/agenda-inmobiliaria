import test from 'node:test';
import assert from 'node:assert/strict';
import { mensajeContacto, quitarEnlacesDeAsesor, instruccionEquipo, esPeticionNueva, tocaRespaldo, elegirResponsable } from '../supabase/functions/_shared/wa-atencion.ts';
import { destinoPermitido, normalizarCelular, textoDePlantilla } from '../supabase/functions/_shared/wa-plantilla.ts';
import { PLANTILLAS_META, conPlantillasMeta } from '../aplicacion/js/whatsapp-plantillas.js';

const cfg = { contactos: { por_ciudad: [{ ciudad: 'Bogotá', whatsapp: '3000000001' }, { ciudad: 'Barranquilla', whatsapp: '3000000002' }], wa_contabilidad: '3000000009' } };

test('contacto: solo el de la ciudad; sin ciudad, todos', () => {
  const t = mensajeContacto(cfg, 'bogota');
  assert.match(t, /wa\.me\/573000000001/); assert.doesNotMatch(t, /573000000002/);
  assert.match(mensajeContacto(cfg, null), /573000000002/);
});
test('contacto: un mismo número para todas las ciudades sale una sola vez', () => {
  const uno = { contactos: { por_ciudad: ['Bogotá', 'Chía', 'Medellín'].map((ciudad) => ({ ciudad, whatsapp: '3000000007' })) } };
  assert.equal(mensajeContacto(uno, null).match(/wa\.me/g).length, 1);
});
test('contacto: nunca hay número si no está configurado o la empresa lo desactivó', () => {
  assert.equal(mensajeContacto({ contactos: { por_ciudad: [] } }, 'Bogotá'), null);
  assert.equal(mensajeContacto({ ...cfg, compartir_whatsapp_asesor: false }, 'Bogotá'), null);
});
test('red de seguridad: quita enlaces de asesores y deja el de contabilidad', () => {
  const r = quitarEnlacesDeAsesor('Con gusto.\nAsesor: https://wa.me/573000000001\nContabilidad: https://wa.me/573000000009', cfg);
  assert.doesNotMatch(r, /573000000001/); assert.match(r, /573000000009/); assert.match(r, /Con gusto/);
  assert.equal(quitarEnlacesDeAsesor('https://wa.me/573001112233', cfg), 'Un asesor le ayudará con su solicitud.');
  assert.equal(quitarEnlacesDeAsesor('', cfg), '');
});
test('instrucciones: ninguna pide a la IA escribir números', () => {
  for (const [a, b] of [[true, true], [false, true], [false, false]]) assert.doesNotMatch(instruccionEquipo(a, b), /dale el WhatsApp/i);
});
test('petición nueva y respaldo', () => {
  const ahora = Date.parse('2026-12-02T15:00:00Z');
  const hace = (m) => new Date(ahora - m * 60000).toISOString();
  assert.equal(esPeticionNueva(null, null, ahora), true);
  assert.equal(esPeticionNueva(hace(5), null, ahora), false);
  assert.equal(esPeticionNueva(hace(5), hace(2), ahora), true);
  const c = { pidio_persona_en: hace(12), respaldo_enviado_en: null, requiere_atencion: true, estado: 'ia' };
  assert.equal(tocaRespaldo(c, 10, null, ahora), true);
  assert.equal(tocaRespaldo(c, 10, hace(3), ahora), false);
  assert.equal(tocaRespaldo(c, 15, null, ahora), false);
  assert.equal(tocaRespaldo(c, null, null, ahora), false);
  assert.equal(tocaRespaldo({ ...c, respaldo_enviado_en: hace(1) }, 10, null, ahora), false);
  assert.equal(tocaRespaldo({ ...c, requiere_atencion: false }, 10, null, ahora), false);
});
test('reparto: solo disponibles y el de menos chats', () => {
  assert.equal(elegirResponsable(['a', 'b', 'c'], ['b', 'c'], { b: 3, c: 1 }), 'c');
  assert.equal(elegirResponsable(['a'], ['b'], {}), null);
});
test('seguro de pruebas: fuera del bot nuevo solo números de prueba', () => {
  const t = normalizarCelular('300 000 0000');
  assert.equal(t, '573000000000');
  assert.equal(destinoPermitido({ modo: 'pruebas', numeros_prueba: [t] }, t), true);
  assert.notEqual(destinoPermitido({ modo: 'pruebas', numeros_prueba: [t] }, '573111111111'), true);
  assert.notEqual(destinoPermitido({ modo: 'observador' }, t), true);
  assert.notEqual(destinoPermitido({ modo: 'nuevo', numeros_bloqueados: [t] }, t), true);
  assert.equal(destinoPermitido({ modo: 'nuevo' }, t), true);
  assert.equal(normalizarCelular('123'), null);
});
test('plantillas de Meta: idioma de Colombia, sin duplicar', () => {
  const r = conPlantillasMeta([{ nombre: 'coordinar_reparacion_locativa', idioma: 'es', texto: 'x' }, { nombre: 'otra', texto: 'y' }]);
  assert.equal(r.length, PLANTILLAS_META.length + 1);
  assert.ok(r.filter((p) => p.nombre !== 'otra').every((p) => p.idioma === 'es_CO'));
  assert.equal(textoDePlantilla({ texto: 'Hola {{1}}' }, ['Ana']), 'Hola Ana');
});

import { minutosReactivar } from '../supabase/functions/_shared/wa-atencion.ts';
import { limitarReescritura, proporcionCambiada } from '../supabase/functions/_shared/wa-revision.ts';
test('reactivar la IA: minutos, o las horas antiguas, o nunca', () => {
  assert.equal(minutosReactivar({ contactos: { reactivar_ia_minutos: 10 }, reactivar_ia_horas: 5 }), 10);
  assert.equal(minutosReactivar({ contactos: {}, reactivar_ia_horas: 2 }), 120);
  assert.equal(minutosReactivar({ contactos: {} }), 0);
});
test('revisión: corregir tildes y comas se acepta; reescribir se descarta', () => {
  const base = { veredicto: 'mejorar', errores_ortografia: true, cambios: [], alertas: [] };
  const mio = 'hola buenas tardes el apartamento esta disponible, quiere visitarlo mañana';
  const ok = limitarReescritura(mio, { ...base, texto_sugerido: 'Hola, buenas tardes. El apartamento está disponible, ¿quiere visitarlo mañana?' });
  assert.equal(ok.reescritura_descartada, false);
  assert.match(ok.texto_sugerido, /está disponible/);
  const nuevo = limitarReescritura(mio, { ...base, texto_sugerido: 'Estimado cliente, con mucho gusto le informo que contamos con ese inmueble y quedamos atentos a coordinar una cita cuando usted prefiera.' });
  assert.equal(nuevo.reescritura_descartada, true);
  assert.equal(nuevo.texto_sugerido, mio);
  const riesgo = limitarReescritura(mio, { ...base, veredicto: 'no_enviar', texto_sugerido: 'Otra versión completamente distinta y segura del mensaje.' });
  assert.equal(riesgo.reescritura_descartada, false);
  assert.equal(proporcionCambiada('Hola, ¿cómo está?', 'hola como esta'), 0);
});
