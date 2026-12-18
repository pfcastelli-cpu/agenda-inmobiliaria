import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

function simular(codigos, fallo) {
  const propiedades = { INTERESES_ULTIMA_FILA:'389' };
  const registros = new Map(), log=[];
  const filas=codigos.map((c,i)=>['01/12/2026 08:15:00','Ciudad','10000'+i,'Venta','Casa',c,'Ejemplo','No']);
  const hoja={getLastRow:()=>389+filas.length,getRange:(n)=>({getValues:()=>filas.slice(n-390)})};
  const ctx=vm.createContext({
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>propiedades[k],setProperty:(k,v)=>propiedades[k]=v})},
    SpreadsheetApp:{openById:()=>({getSheetByName:()=>hoja})},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(alg,s)=>[...createHash(alg).update(s).digest()]},
    Logger:{log:m=>log.push(m)}
  });
  vm.runInContext(readFileSync(new URL('../sincronizacion/importar-calendar-y-bot.gs',import.meta.url),'utf8'),ctx);
  ctx.propsImp_=()=>({hojaBot:'local',empresaId:'ejemplo'});
  ctx.rest_=(_,metodo,ruta,lote,extra)=>{
    if(metodo==='get') return [{numero_inmueble:123}];
    assert.equal(extra.Prefer,'resolution=ignore-duplicates,return=minimal');
    if(fallo && lote.some(x=>x.clave.endsWith('|999')))throw Error('Supabase '+fallo+': rechazo');
    for(const x of lote) registros.set(x.clave,x);
  };
  return {ctx,propiedades,registros,log,filas};
}
test('ensayo de 60 filas, sin envío en seco, portal separado, reintento sin duplicar',()=>{
  const {ctx,propiedades,registros,log}=simular(['507-M9999999',...Array(48).fill(123),...Array(11).fill('N/A')]);
  assert.equal(ctx.PRUEBA_interesesEnSeco().sinInmueble,12);
  assert.equal(registros.size,0);
  assert.equal(propiedades.INTERESES_ULTIMA_FILA,'389');
  ctx.importarInteresesBot();
  assert.equal(registros.size,60);
  assert.equal([...registros.values()].filter(r=>r.numero_inmueble===123).length,48);
  assert.ok([...registros.values()].some(r=>r.clave.endsWith('|507-M9999999')&&r.numero_inmueble===null));
  assert.equal(propiedades.INTERESES_ULTIMA_FILA,'449');
  propiedades.INTERESES_ULTIMA_FILA='389';
  ctx.importarInteresesBot();
  assert.equal(registros.size,60);
  assert.match(log.join(' '),/fila 390/);
  assert.doesNotMatch(log.join(' '),/100000|507-M/);
});
test('una fila rechazada no bloquea las posteriores ni se pierde al reintentar',()=>{
  const {ctx,propiedades,registros}=simular([123,'999',123],400);
  assert.throws(()=>ctx.importarInteresesBot(),/391/);
  assert.equal(registros.size,2);
  assert.equal(propiedades.INTERESES_ULTIMA_FILA,'390');
});
test('caída del servicio conserva el punto de lectura y una fecha inválida no se inventa',()=>{
  const {ctx,propiedades,filas}=simular([123,'999'],503);
  assert.throws(()=>ctx.importarInteresesBot(),/reintento/);
  assert.equal(propiedades.INTERESES_ULTIMA_FILA,'389');
  assert.equal(ctx.parsearFechaBot_('31/02/2026 08:00:00'),null);
  filas[0][0]='sin fecha';
  assert.throws(()=>ctx.PRUEBA_interesesEnSeco(),/390/);
});
