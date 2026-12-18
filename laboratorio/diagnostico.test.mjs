import {test} from 'node:test';
import assert from 'node:assert/strict';
import {iniciarRegistroFallos} from '../aplicacion/js/fallos-cliente.js';
test('promesa rechazada identifica pantalla y posición sin copiar mensaje ni URL',()=>{
  const eventos={},datos=[];
  globalThis.window={location:{origin:'https://ejemplo.test',pathname:'/'},navigator:{onLine:true},addEventListener:(k,f)=>eventos[k]=f};
  globalThis.document={querySelector:()=>({dataset:{view:'agenda'}})};
  try {
    iniciarRegistroFallos({functions:{invoke:(_,x)=>datos.push(x.body)}});
    eventos.unhandledrejection({reason:{name:'TypeError',stack:'dato privado\n at https://ejemplo.test/assets/app.js:10:223'}});
    assert.equal(datos[0].operacion,'agenda-typeerror-l10-c223');
    eventos.unhandledrejection({reason:{name:'dato privado'}});
    assert.equal(datos[1].operacion,'agenda-error');
    assert.doesNotMatch(JSON.stringify(datos),/privado|ejemplo.test/);
  } finally {delete globalThis.window;delete globalThis.document;}
});

test('distingue una solicitud cancelada de una desconexión sin exponer parámetros',async()=>{
  const previo=globalThis.fetch;
  const datos=[];
  try {
    globalThis.fetch=async()=>{throw new DOMException('detalle privado','AbortError')};
    globalThis.window={location:{pathname:'/'},navigator:{onLine:true},addEventListener(){}};
    const modulo=await import('../aplicacion/js/fallos-cliente.js?ensayo');
    modulo.iniciarRegistroFallos({functions:{invoke:(_,x)=>datos.push(x.body)}});
    await assert.rejects(modulo.fetchVigilado('https://ejemplo.test/rest/v1/rpc/agenda_sugerir_horarios?token=privado'));
    assert.equal(datos[0].operacion,'agenda_sugerir_horarios-cancelada');
    assert.doesNotMatch(JSON.stringify(datos),/privado/);
  } finally {globalThis.fetch=previo;delete globalThis.window;}
});
