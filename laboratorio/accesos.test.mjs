import {test} from 'node:test';
import assert from 'node:assert/strict';
import {destinoAcceso} from '../supabase/functions/_shared/destino-acceso.ts';
const config={empresa:{slug:'patrimonios'},correo_modo_pruebas:true,correo_pruebas_destino:'prueba@example.test'};
const cuenta='equipo@example.test';
test('accesos de Patrimonios al equipo sin alterar el modo general',()=>{
  assert.deepEqual(destinoAcceso(config,cuenta),{destino:cuenta,modoPruebas:false});
  assert.equal(config.correo_modo_pruebas,true);
  assert.equal(destinoAcceso(config,cuenta+',otro@example.test'),null);
});
test('otras empresas conservan su modo y no se envía si falta buzón de pruebas',()=>{
  const otra={...config,empresa:{slug:'otra'}};
  assert.deepEqual(destinoAcceso(otra,cuenta),{destino:config.correo_pruebas_destino,modoPruebas:true});
  assert.equal(destinoAcceso({...otra,correo_pruebas_destino:null},cuenta),null);
  assert.equal(destinoAcceso({...otra,correo_modo_pruebas:false},cuenta).destino,cuenta);
});
